package main

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"fmt"
	mrand "math/rand"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

type apiErr struct {
	msg  string
	code int
}

func fail(msg string, code int) { panic(apiErr{msg, code}) }

var categories = map[string]string{"individual": "IND", "school": "SCH", "open": "OPN", "government": "GOV"}

/* ---------- input helpers ---------- */

type In map[string]any

func (in In) s(k string, max int) string {
	v := strings.TrimSpace(toStr(in[k]))
	if utf8.RuneCountInString(v) > max {
		v = string([]rune(v)[:max])
	}
	return v
}
func (in In) i(k string, def int) int {
	n, err := strconv.Atoi(strings.TrimSpace(toStr(in[k])))
	if err != nil {
		return def
	}
	return n
}
func (in In) has(k string) bool { _, ok := in[k]; return ok }

func clamp(v, lo, hi int) int {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

var digitsOnly = regexp.MustCompile(`[^0-9]`)
var phoneChars = regexp.MustCompile(`[^0-9+]`)
var splitLine = regexp.MustCompile(`\s*[|,\t]\s*`)

func randHex(n int) string { b := make([]byte, n); rand.Read(b); return hex.EncodeToString(b) }

/* ---------- admin sessions (stored in the DB so it works on Vercel / many server copies) ---------- */

func isAdmin(r *http.Request) bool {
	c, err := r.Cookie("hub_admin")
	if err != nil || c.Value == "" {
		return false
	}
	return queryOne(`SELECT token FROM admin_sessions WHERE token = $1 AND expires_at > $2`, c.Value, now()) != nil
}
func requireAdmin(r *http.Request) {
	if !isAdmin(r) {
		fail("Admin login required", 401)
	}
}

/* ---------- domain helpers ---------- */

func teamByToken(tok string) M {
	if tok == "" {
		fail("Not logged in", 401)
	}
	t := queryOne(`SELECT * FROM teams WHERE token = $1`, tok)
	if t == nil {
		fail("Session expired — please log in again", 401)
	}
	return t
}

func boothFor(name string) string {
	r := queryOne(`SELECT booth FROM booth_map WHERE name_key = $1 LIMIT 1`, nameKey(name))
	if r == nil {
		return ""
	}
	return toStr(r["booth"])
}

func ensureVoucher(t M) M {
	if settings()["wifi_mode"] != "voucher" || toStr(t["wifi_user"]) != "" {
		return t
	}
	v := queryOne(`SELECT * FROM wifi_vouchers WHERE team_id IS NULL ORDER BY id LIMIT 1`)
	if v == nil {
		return t
	}
	if dbExec(`UPDATE wifi_vouchers SET team_id = $1, assigned_at = $2 WHERE id = $3 AND team_id IS NULL`, t["id"], now(), v["id"]) != 1 {
		return t
	}
	dbExec(`UPDATE teams SET wifi_user = $1, wifi_pass = $2 WHERE id = $3`, v["username"], v["password"], t["id"])
	t["wifi_user"], t["wifi_pass"] = v["username"], v["password"]
	return t
}

func teamPayload(t M) M {
	t = ensureVoucher(t)
	id := t["id"]
	delete(t, "token")
	return M{
		"team":        t,
		"attendance":  queryMaps(`SELECT day, present_count, checked_at FROM attendance WHERE team_id = $1 ORDER BY day`, id),
		"issues":      queryMaps(`SELECT id, type, message, status, handled_by, admin_note, created_at, updated_at FROM issues WHERE team_id = $1 ORDER BY id DESC LIMIT 30`, id),
		"emergencies": queryMaps(`SELECT id, message, status, acked_by, created_at, acked_at FROM emergencies WHERE team_id = $1 ORDER BY id DESC LIMIT 10`, id),
		"feedback":    queryMaps(`SELECT day, created_at FROM feedback WHERE team_id = $1 ORDER BY id DESC`, id),
		"settings":    publicSettings(),
		"today":       today(),
		"server_time": now(),
	}
}

// checkVolunteer only verifies the PIN (desk use — does NOT put them on SOS duty)
func checkVolunteer(in In) string {
	pin := settings()["volunteer_pin"]
	name := in.s("name", 80)
	if toStr(in["pin"]) != pin || name == "" {
		fail("Wrong volunteer PIN", 401)
	}
	return name
}

// requireVolunteer verifies the PIN and marks them on duty (can receive SOS)
func requireVolunteer(in In) string {
	name := checkVolunteer(in)
	dbExec(`INSERT INTO volunteers (name, last_seen) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET last_seen = EXCLUDED.last_seen`, name, now())
	return name
}

func onlineVolunteers() []string {
	var out []string
	for _, r := range queryMaps(`SELECT name FROM volunteers WHERE last_seen >= $1`, ago(20)) {
		out = append(out, toStr(r["name"]))
	}
	return out
}

var dispatchMu sync.Mutex

// dispatchSOS rings ONE random online volunteer per open SOS; re-picks after timeout.
func dispatchSOS() {
	dispatchMu.Lock()
	defer dispatchMu.Unlock()
	open := queryMaps(`SELECT * FROM emergencies WHERE status = 'open'`)
	if len(open) == 0 {
		return
	}
	online := onlineVolunteers()
	if len(online) == 0 {
		return
	}
	timeout, _ := strconv.Atoi(settings()["sos_timeout"])
	if timeout < 15 {
		timeout = 45
	}
	in := func(list []string, s string) bool {
		for _, x := range list {
			if x == s {
				return true
			}
		}
		return false
	}
	for _, e := range open {
		cur := toStr(e["assigned_to"])
		at := toStr(e["assigned_at"])
		stale := cur == "" || !in(online, cur) || at < ago(timeout)
		if !stale {
			continue
		}
		var tried []string
		for _, x := range strings.Split(toStr(e["tried"]), "|") {
			if x != "" {
				tried = append(tried, x)
			}
		}
		var pool []string
		for _, v := range online {
			if !in(tried, v) {
				pool = append(pool, v)
			}
		}
		if len(pool) == 0 { // everyone tried — start a new round (skip current if possible)
			tried = nil
			for _, v := range online {
				if v != cur {
					pool = append(pool, v)
				}
			}
			if len(pool) == 0 {
				pool = online
			}
		}
		pick := pool[mrand.Intn(len(pool))]
		tried = append(tried, pick)
		dbExec(`UPDATE emergencies SET assigned_to = $1, assigned_at = $2, tried = $3 WHERE id = $4 AND status = 'open'`,
			pick, now(), strings.Join(tried, "|"), e["id"])
	}
}

func liveAlerts() M {
	return M{
		"emergencies": queryMaps(`SELECT e.*, t.name team_name, t.code team_code, t.booth, t.phone, t.leader, t.category
			FROM emergencies e LEFT JOIN teams t ON t.id = e.team_id WHERE e.status IN ('open','acknowledged') ORDER BY e.id DESC LIMIT 20`),
		"issues": queryMaps(`SELECT i.*, t.name team_name, t.code team_code, t.booth, t.phone
			FROM issues i LEFT JOIN teams t ON t.id = i.team_id WHERE i.status IN ('open','in_progress') ORDER BY i.id DESC LIMIT 50`),
		"volunteers":  queryMaps(`SELECT name, last_seen FROM volunteers WHERE last_seen >= $1 ORDER BY name`, ago(20)),
		"server_time": now(),
	}
}

func merge(a, b M) M {
	for k, v := range b {
		a[k] = v
	}
	return a
}

// baseURL is the address phones should open. Priority: Public URL setting →
// the address this request came in on (works on Render/online) → laptop WiFi IP.
func baseURL(r *http.Request) string {
	if u := strings.TrimSpace(settings()["public_url"]); u != "" {
		return strings.TrimRight(u, "/") + "/"
	}
	host := r.Host
	if host != "" && !strings.HasPrefix(host, "localhost") && !strings.HasPrefix(host, "127.") && !strings.HasPrefix(host, "[::1]") {
		scheme := "http"
		if r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
			scheme = "https"
		}
		return scheme + "://" + host + "/"
	}
	if a := lanAddr(); a != "" {
		return "http://" + a + "/"
	}
	return "http://localhost:" + cfg.Port + "/"
}

func isEventDay() bool {
	s := settings()
	if s["test_mode"] == "1" {
		return true
	}
	for _, d := range strings.Split(s["days"], ",") {
		if strings.TrimSpace(d) == today() {
			return true
		}
	}
	return false
}

// arrivalDay is the workshop day an arrival counts for (test mode → first day when today isn't one).
func arrivalDay() string {
	s := settings()
	days := strings.Split(s["days"], ",")
	for _, d := range days {
		if strings.TrimSpace(d) == today() {
			return today()
		}
	}
	if s["test_mode"] == "1" && len(days) > 0 && strings.TrimSpace(days[0]) != "" {
		return strings.TrimSpace(days[0])
	}
	return today()
}

// markArrived records attendance for the arrival day if today is a workshop day (or test mode).
func markArrived(teamID int, present int) bool {
	if !isEventDay() {
		return false
	}
	dbExec(`INSERT INTO attendance (team_id, day, present_count, checked_at) VALUES ($1,$2,$3,$4)
		ON CONFLICT (team_id, day) DO UPDATE SET present_count = EXCLUDED.present_count`, teamID, arrivalDay(), present, now())
	return true
}

func registerTeam(in In) M {
	name := in.s("name", 120)
	cat := toStr(in["category"])
	phone := phoneChars.ReplaceAllString(toStr(in["phone"]), "")
	prefix, okCat := categories[cat]
	if name == "" || !okCat || len(phone) < 9 {
		fail("Team name, category and a valid phone number are required", 400)
	}
	for _, r := range queryMaps(`SELECT name FROM teams`) {
		if nameKey(toStr(r["name"])) == nameKey(name) {
			fail("\""+toStr(r["name"])+"\" is already in the team list — pick it under ARRIVALS instead.", 400)
		}
	}
	token := randHex(24)
	var id int64
	err := db.QueryRow(`INSERT INTO teams (code, token, name, category, institution, district, leader, phone, members, member_names, booth, created_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
		"TMP"+randHex(4), token, name, cat, in.s("institution", 160), in.s("district", 80), in.s("leader", 120), phone,
		clamp(in.i("members", 1), 1, 30), in.s("member_names", 1000), boothFor(name), now()).Scan(&id)
	if err != nil {
		panic(err)
	}
	dbExec(`UPDATE teams SET code = $1 WHERE id = $2`, fmt.Sprintf("%s-%03d", prefix, id), id)
	return merge(M{"token": token}, teamPayload(queryOne(`SELECT * FROM teams WHERE id = $1`, id)))
}

/* ---------- the API ---------- */

func apiHandler(w http.ResponseWriter, r *http.Request) {
	in := In{}
	for k, v := range r.URL.Query() {
		in[k] = v[0]
	}
	if r.Method == http.MethodPost {
		var body map[string]any
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
		dec.UseNumber()
		if dec.Decode(&body) == nil {
			for k, v := range body {
				if n, ok := v.(json.Number); ok {
					v = n.String()
				}
				in[k] = v
			}
		}
	}
	defer func() {
		if rec := recover(); rec != nil {
			if e, ok := rec.(apiErr); ok {
				writeJSON(w, e.code, M{"ok": false, "error": e.msg})
				return
			}
			fmt.Println("server error:", rec)
			writeJSON(w, 500, M{"ok": false, "error": fmt.Sprint("Server error: ", rec)})
		}
	}()
	action := toStr(in["action"])
	if action == "export" {
		requireAdmin(r)
		exportCSV(w, in.s("what", 20))
		return
	}
	res := handle(action, in, w, r)
	res["ok"] = true
	writeJSON(w, 200, res)
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

func handle(action string, in In, w http.ResponseWriter, r *http.Request) M {
	switch action {

	/* ---------------- PUBLIC / TEAM ---------------- */
	case "settings":
		return M{"settings": publicSettings(), "today": today()}

	case "register":
		if settings()["self_register"] != "1" {
			fail("Registration is done at the registration desk — scan the QR code they give you.", 403)
		}
		return registerTeam(in)

	case "desk_register":
		checkVolunteer(in)
		return merge(registerTeam(in), M{"base_url": baseURL(r)})

	case "desk_teams":
		checkVolunteer(in)
		return M{"base_url": baseURL(r), "teams": queryMaps(`SELECT t.id, t.code, t.token, t.name, t.category, t.institution, t.leader, t.phone, t.members, t.booth, t.created_at,
			(SELECT COUNT(*) FROM attendance a WHERE a.team_id = t.id) days_present,
			(SELECT COUNT(*) FROM attendance a WHERE a.team_id = t.id AND a.day = $1) arrived_today
			FROM teams t ORDER BY LOWER(t.name)`, arrivalDay()), "today": arrivalDay(), "is_event_day": isEventDay()}

	case "desk_arrive": // team from the list arrived: fill details, mark today's attendance, return its QR
		checkVolunteer(in)
		id := in.i("team_id", 0)
		t := queryOne(`SELECT * FROM teams WHERE id = $1`, id)
		if t == nil {
			fail("Team not found", 404)
		}
		cat := toStr(in["category"])
		phone := phoneChars.ReplaceAllString(toStr(in["phone"]), "")
		if _, ok := categories[cat]; !ok || len(phone) < 9 || in.s("leader", 120) == "" {
			fail("Category, leader name and a valid phone number are required", 400)
		}
		members := clamp(in.i("members", 1), 1, 30)
		dbExec(`UPDATE teams SET category = $1, leader = $2, phone = $3, members = $4, institution = $5, district = $6,
			member_names = $7 WHERE id = $8`, cat, in.s("leader", 120), phone, members, in.s("institution", 160), in.s("district", 80), in.s("member_names", 1000), id)
		if strings.HasPrefix(toStr(t["code"]), "TM-") { // give the code its category prefix
			dbExec(`UPDATE teams SET code = $1 WHERE id = $2`, fmt.Sprintf("%s-%03d", categories[cat], id), id)
		}
		marked := markArrived(id, members)
		t = queryOne(`SELECT * FROM teams WHERE id = $1`, id)
		return merge(M{"token": t["token"], "attendance_marked": marked, "base_url": baseURL(r)}, teamPayload(t))

	case "desk_attend": // already-registered team arrived again (day 2)
		checkVolunteer(in)
		id := in.i("team_id", 0)
		t := queryOne(`SELECT members FROM teams WHERE id = $1`, id)
		if t == nil {
			fail("Team not found", 404)
		}
		m, _ := strconv.Atoi(toStr(t["members"]))
		if !markArrived(id, clamp(in.i("present_count", m), 1, 30)) {
			fail("Today is not a workshop day (turn on Test mode in Settings to try it)", 400)
		}
		return M{}

	case "admin_dedupe":
		requireAdmin(r)
		n := dedupeTeams()
		db.Exec(`CREATE UNIQUE INDEX IF NOT EXISTS teams_name_key ON teams ((regexp_replace(lower(name), '[^a-z0-9]', '', 'g')))`)
		return M{"removed": n}

	case "admin_roster":
		requireAdmin(r)
		return M{"added": importRoster(in.s("text", 60000))}

	case "admin_team_token":
		requireAdmin(r)
		t := queryOne(`SELECT token, code, name, booth FROM teams WHERE id = $1`, in.i("id", 0))
		if t == nil {
			fail("Team not found", 404)
		}
		return merge(t, M{"base_url": baseURL(r)})

	case "login":
		code := strings.ToUpper(in.s("code", 16))
		phone := digitsOnly.ReplaceAllString(toStr(in["phone"]), "")
		t := queryOne(`SELECT * FROM teams WHERE UPPER(code) = $1`, code)
		tp := digitsOnly.ReplaceAllString(toStr(t["phone"]), "")
		if t == nil || len(phone) < 4 || len(tp) < 4 || tp[len(tp)-4:] != phone[len(phone)-4:] {
			fail("Team code or phone number does not match", 400)
		}
		return merge(M{"token": t["token"]}, teamPayload(t))

	case "me":
		return teamPayload(teamByToken(toStr(in["token"])))

	case "attend":
		t := teamByToken(toStr(in["token"]))
		s := settings()
		day := in.s("day", 10)
		if day == "" {
			day = today()
		}
		valid := false
		for _, d := range strings.Split(s["days"], ",") {
			if strings.TrimSpace(d) == day {
				valid = true
			}
		}
		if !valid {
			fail("That is not a workshop day", 400)
		}
		if s["test_mode"] != "1" && day != today() {
			fail("Check-in for "+day+" opens on that day only", 400)
		}
		members, _ := strconv.Atoi(toStr(t["members"]))
		present := clamp(in.i("present_count", members), 1, 30)
		dbExec(`INSERT INTO attendance (team_id, day, present_count, checked_at) VALUES ($1,$2,$3,$4)
			ON CONFLICT (team_id, day) DO UPDATE SET present_count = EXCLUDED.present_count`, t["id"], day, present, now())
		return teamPayload(t)

	case "feedback":
		t := teamByToken(toStr(in["token"]))
		dbExec(`INSERT INTO feedback (team_id, day, accom_rating, accom_note, food_rating, food_note, overall_rating, problems, comments, created_at)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, t["id"], today(), clamp(in.i("accom_rating", 0), 0, 5), in.s("accom_note", 1500),
			clamp(in.i("food_rating", 0), 0, 5), in.s("food_note", 1500), clamp(in.i("overall_rating", 0), 0, 5),
			in.s("problems", 2000), in.s("comments", 2000), now())
		return teamPayload(t)

	case "issue":
		t := teamByToken(toStr(in["token"]))
		msg := in.s("message", 1500)
		if msg == "" {
			fail("Please describe the issue", 400)
		}
		typ := in.s("type", 40)
		if typ == "" {
			typ = "Other"
		}
		dbExec(`INSERT INTO issues (team_id, type, message, status, created_at, updated_at) VALUES ($1,$2,$3,'open',$4,$4)`, t["id"], typ, msg, now())
		return teamPayload(t)

	case "sos":
		t := teamByToken(toStr(in["token"]))
		if queryOne(`SELECT id FROM emergencies WHERE team_id = $1 AND status = 'open' AND created_at >= $2`, t["id"], ago(60)) == nil {
			msg := in.s("message", 600)
			if msg == "" {
				msg = "EMERGENCY — immediate help needed"
			}
			locn := in.s("location", 160)
			if locn == "" {
				locn = "Booth " + toStr(t["booth"])
			}
			dbExec(`INSERT INTO emergencies (team_id, message, location, status, tried, created_at) VALUES ($1,$2,$3,'open','',$4)`, t["id"], msg, locn, now())
		}
		dispatchSOS()
		return teamPayload(t)

	/* ---------------- VOLUNTEER ---------------- */
	case "vol_poll":
		requireVolunteer(in)
		dispatchSOS()
		return liveAlerts()

	case "vol_ack":
		name := requireVolunteer(in)
		dbExec(`UPDATE emergencies SET status = 'acknowledged', acked_by = $1, acked_at = $2 WHERE id = $3 AND status = 'open'`, name, now(), in.i("id", 0))
		return liveAlerts()

	case "vol_resolve_sos":
		name := requireVolunteer(in)
		dbExec(`UPDATE emergencies SET status = 'resolved', acked_by = COALESCE(acked_by, $1), acked_at = COALESCE(acked_at, $2) WHERE id = $3`, name, now(), in.i("id", 0))
		return liveAlerts()

	case "vol_issue":
		name := requireVolunteer(in)
		status := toStr(in["status"])
		if status != "resolved" {
			status = "in_progress"
		}
		dbExec(`UPDATE issues SET status = $1, handled_by = $2, updated_at = $3 WHERE id = $4`, status, name, now(), in.i("id", 0))
		return liveAlerts()

	/* ---------------- ADMIN ---------------- */
	case "admin_login":
		if subtle.ConstantTimeCompare([]byte(toStr(in["password"])), []byte(cfg.AdminPassword)) != 1 {
			fail("Wrong password", 401)
		}
		tok := randHex(24)
		dbExec(`DELETE FROM admin_sessions WHERE expires_at < $1`, now())
		dbExec(`INSERT INTO admin_sessions (token, expires_at) VALUES ($1, $2)`, tok, time.Now().In(loc).Add(24*time.Hour).Format("2006-01-02 15:04:05"))
		http.SetCookie(w, &http.Cookie{Name: "hub_admin", Value: tok, Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode, MaxAge: 86400, Secure: r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https"})
		return M{}

	case "admin_logout":
		if c, err := r.Cookie("hub_admin"); err == nil {
			dbExec(`DELETE FROM admin_sessions WHERE token = $1`, c.Value)
		}
		http.SetCookie(w, &http.Cookie{Name: "hub_admin", Value: "", Path: "/", MaxAge: -1})
		return M{}

	case "admin_data":
		requireAdmin(r)
		dispatchSOS()
		teams := queryMaps(`SELECT * FROM teams ORDER BY id DESC`)
		for _, t := range teams {
			delete(t, "token")
		}
		return M{
			"teams":       teams,
			"attendance":  queryMaps(`SELECT * FROM attendance ORDER BY id DESC`),
			"feedback":    queryMaps(`SELECT f.*, t.name team_name, t.code team_code, t.category FROM feedback f LEFT JOIN teams t ON t.id = f.team_id ORDER BY f.id DESC`),
			"issues":      queryMaps(`SELECT i.*, t.name team_name, t.code team_code, t.booth, t.phone FROM issues i LEFT JOIN teams t ON t.id = i.team_id ORDER BY i.id DESC`),
			"emergencies": queryMaps(`SELECT e.*, t.name team_name, t.code team_code, t.booth, t.phone, t.leader FROM emergencies e LEFT JOIN teams t ON t.id = e.team_id ORDER BY e.id DESC`),
			"settings":    settings(),
			"booth_map":   queryMaps(`SELECT * FROM booth_map ORDER BY id`),
			"vouchers":    queryMaps(`SELECT v.*, t.name team_name, t.code team_code FROM wifi_vouchers v LEFT JOIN teams t ON t.id = v.team_id ORDER BY v.id`),
			"server_addr": lanAddr(),
			"live":        liveAlerts(),
		}

	case "admin_team_save":
		requireAdmin(r)
		id := in.i("id", 0)
		fields := map[string]int{"name": 120, "institution": 160, "district": 80, "leader": 120, "phone": 30, "booth": 20, "member_names": 1000}
		for k, max := range fields {
			if in.has(k) {
				dbExec(`UPDATE teams SET `+k+` = $1 WHERE id = $2`, in.s(k, max), id)
			}
		}
		if in.has("members") {
			dbExec(`UPDATE teams SET members = $1 WHERE id = $2`, clamp(in.i("members", 1), 1, 30), id)
		}
		if _, ok := categories[toStr(in["category"])]; ok {
			dbExec(`UPDATE teams SET category = $1 WHERE id = $2`, toStr(in["category"]), id)
		}
		return M{}

	case "admin_team_delete":
		requireAdmin(r)
		id := in.i("id", 0)
		for _, tb := range []string{"attendance", "feedback", "issues", "emergencies"} {
			dbExec(`DELETE FROM `+tb+` WHERE team_id = $1`, id)
		}
		dbExec(`UPDATE wifi_vouchers SET team_id = NULL, assigned_at = NULL WHERE team_id = $1`, id)
		dbExec(`DELETE FROM teams WHERE id = $1`, id)
		return M{}

	case "admin_attend":
		requireAdmin(r)
		id, day := in.i("team_id", 0), in.s("day", 10)
		if in.i("remove", 0) == 1 {
			dbExec(`DELETE FROM attendance WHERE team_id = $1 AND day = $2`, id, day)
		} else {
			dbExec(`INSERT INTO attendance (team_id, day, present_count, checked_at) VALUES ($1,$2,$3,$4) ON CONFLICT (team_id, day) DO NOTHING`,
				id, day, clamp(in.i("present_count", 1), 1, 30), now())
		}
		return M{}

	case "admin_issue":
		requireAdmin(r)
		status := toStr(in["status"])
		if status != "in_progress" && status != "resolved" {
			status = "open"
		}
		dbExec(`UPDATE issues SET status = $1, admin_note = $2, handled_by = COALESCE(handled_by, 'Admin'), updated_at = $3 WHERE id = $4`,
			status, in.s("admin_note", 600), now(), in.i("id", 0))
		return M{}

	case "admin_sos":
		requireAdmin(r)
		status := toStr(in["status"])
		if status != "resolved" {
			status = "acknowledged"
		}
		dbExec(`UPDATE emergencies SET status = $1, acked_by = COALESCE(acked_by, 'Admin'), acked_at = COALESCE(acked_at, $2) WHERE id = $3`, status, now(), in.i("id", 0))
		return M{}

	case "admin_sos_reassign":
		requireAdmin(r)
		dbExec(`UPDATE emergencies SET assigned_to = NULL, assigned_at = NULL WHERE id = $1 AND status = 'open'`, in.i("id", 0))
		dispatchSOS()
		return M{}

	case "admin_booths": // lines: Team name | Booth
		requireAdmin(r)
		text := in.s("text", 60000)
		setSetting("booth_text", text)
		dbExec(`DELETE FROM booth_map`)
		saved, applied := 0, 0
		for _, line := range strings.Split(strings.ReplaceAll(text, "\r", ""), "\n") {
			p := splitLine.Split(strings.TrimSpace(line), -1)
			if len(p) < 2 || strings.TrimSpace(p[0]) == "" || strings.TrimSpace(p[1]) == "" {
				continue
			}
			dbExec(`INSERT INTO booth_map (name_key, booth) VALUES ($1, $2)`, nameKey(p[0]), strings.TrimSpace(p[1]))
			saved++
		}
		for _, t := range queryMaps(`SELECT id, name FROM teams`) {
			if b := boothFor(toStr(t["name"])); b != "" {
				dbExec(`UPDATE teams SET booth = $1 WHERE id = $2`, b, t["id"])
				applied++
			}
		}
		return M{"saved": saved, "applied": applied}

	case "admin_vouchers_add": // lines: username | password  (or one code)
		requireAdmin(r)
		n := 0
		for _, line := range strings.Split(strings.ReplaceAll(in.s("text", 60000), "\r", ""), "\n") {
			p := splitLine.Split(strings.TrimSpace(line), -1)
			if p[0] == "" {
				continue
			}
			pass := ""
			if len(p) > 1 {
				pass = p[1]
			}
			dbExec(`INSERT INTO wifi_vouchers (username, password) VALUES ($1, $2)`, p[0], pass)
			n++
		}
		for _, t := range queryMaps(`SELECT * FROM teams WHERE wifi_user IS NULL OR wifi_user = '' ORDER BY id`) {
			ensureVoucher(t)
		}
		return M{"added": n}

	case "admin_voucher_release":
		requireAdmin(r)
		id := in.i("id", 0)
		if v := queryOne(`SELECT * FROM wifi_vouchers WHERE id = $1`, id); v != nil && v["team_id"] != nil {
			dbExec(`UPDATE teams SET wifi_user = NULL, wifi_pass = NULL WHERE id = $1`, v["team_id"])
		}
		if in.i("delete", 0) == 1 {
			dbExec(`DELETE FROM wifi_vouchers WHERE id = $1`, id)
		} else {
			dbExec(`UPDATE wifi_vouchers SET team_id = NULL, assigned_at = NULL WHERE id = $1`, id)
		}
		return M{}

	case "admin_settings":
		requireAdmin(r)
		for _, k := range []string{"event_name", "event_tagline", "days", "test_mode", "public_url", "wifi_ssid", "wifi_pass", "wifi_note",
			"chief_sec", "meals", "accommodation", "helplines", "announcement", "volunteer_pin", "wifi_mode", "wifi_devices", "wifi_login_url", "sos_timeout", "self_register"} {
			if in.has(k) {
				setSetting(k, in.s(k, 5000))
			}
		}
		return M{"settings": settings()}
	}
	fail("Unknown action", 404)
	return nil
}

func exportCSV(w http.ResponseWriter, what string) {
	q := map[string]string{
		"teams":       `SELECT code, name, category, institution, district, leader, phone, members, member_names, booth, wifi_user, wifi_pass, created_at FROM teams ORDER BY id`,
		"attendance":  `SELECT t.code, t.name, t.category, t.booth, a.day, a.present_count, a.checked_at FROM attendance a JOIN teams t ON t.id = a.team_id ORDER BY a.day, t.code`,
		"feedback":    `SELECT t.code, t.name, t.category, f.day, f.accom_rating, f.accom_note, f.food_rating, f.food_note, f.overall_rating, f.problems, f.comments, f.created_at FROM feedback f JOIN teams t ON t.id = f.team_id ORDER BY f.id`,
		"issues":      `SELECT i.id, t.code, t.name, t.booth, i.type, i.message, i.status, i.handled_by, i.admin_note, i.created_at, i.updated_at FROM issues i JOIN teams t ON t.id = i.team_id ORDER BY i.id`,
		"emergencies": `SELECT e.id, t.code, t.name, t.booth, t.phone, e.message, e.location, e.status, e.assigned_to, e.acked_by, e.created_at, e.acked_at FROM emergencies e JOIN teams t ON t.id = e.team_id ORDER BY e.id`,
	}[what]
	if q == "" {
		fail("Unknown export", 400)
	}
	cols, rows, err := queryRows(q)
	if err != nil {
		panic(err)
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s_%s.csv"`, what, time.Now().In(loc).Format("20060102_150405")))
	w.Write([]byte("\xEF\xBB\xBF"))
	cw := csv.NewWriter(w)
	cw.Write(cols)
	for _, r := range rows {
		rec := make([]string, len(r))
		for i, v := range r {
			rec[i] = toStr(v)
		}
		cw.Write(rec)
	}
	cw.Flush()
}
