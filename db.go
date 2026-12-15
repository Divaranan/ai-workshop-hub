package main

import (
	"context"
	"database/sql"
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"time"

	_ "github.com/lib/pq"
)

var db *sql.DB

// ensureDatabase creates the database named in the URL if it does not exist yet.
func ensureDatabase(raw string) error {
	u, err := url.Parse(raw)
	if err != nil {
		return err
	}
	name := strings.TrimPrefix(u.Path, "/")
	if name == "" || name == "postgres" {
		return nil
	}
	admin := *u
	admin.Path = "/postgres"
	c, err := sql.Open("postgres", admin.String())
	if err != nil {
		return err
	}
	defer c.Close()
	var exists bool
	if err := c.QueryRow(`SELECT EXISTS(SELECT 1 FROM pg_database WHERE datname = $1)`, name).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		_, err = c.Exec(`CREATE DATABASE "` + strings.ReplaceAll(name, `"`, ``) + `"`)
		if err == nil {
			fmt.Println("  ✔ Created database", name)
		}
	}
	return err
}

// cleanDSN drops options lib/pq doesn't understand (Neon adds channel_binding).
func cleanDSN(dsn string) string {
	u, err := url.Parse(dsn)
	if err != nil {
		return dsn
	}
	q := u.Query()
	q.Del("channel_binding")
	u.RawQuery = q.Encode()
	return u.String()
}

func openDB(dsn string) error {
	dsn = cleanDSN(dsn)
	if err := ensureDatabase(dsn); err != nil {
		fmt.Println("  ! Could not check/create the database (fine on hosted Postgres):", err)
	}
	var err error
	db, err = sql.Open("postgres", dsn)
	if err != nil {
		return err
	}
	db.SetMaxOpenConns(20)
	if err = db.Ping(); err != nil {
		return err
	}
	return migrate()
}

func migrate() error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS settings (k VARCHAR(64) PRIMARY KEY, v TEXT)`,
		`CREATE TABLE IF NOT EXISTS teams (id SERIAL PRIMARY KEY, code VARCHAR(16) UNIQUE, token VARCHAR(64) UNIQUE,
			name VARCHAR(120), category VARCHAR(20), institution VARCHAR(160), district VARCHAR(80), leader VARCHAR(120),
			phone VARCHAR(30), members INT, member_names TEXT, booth VARCHAR(20) DEFAULT '', wifi_user VARCHAR(80), wifi_pass VARCHAR(80),
			created_at VARCHAR(20))`,
		`CREATE TABLE IF NOT EXISTS attendance (id SERIAL PRIMARY KEY, team_id INT, day VARCHAR(10), present_count INT,
			checked_at VARCHAR(20), UNIQUE (team_id, day))`,
		`CREATE TABLE IF NOT EXISTS feedback (id SERIAL PRIMARY KEY, team_id INT, day VARCHAR(10), accom_rating INT, accom_note TEXT,
			food_rating INT, food_note TEXT, overall_rating INT, problems TEXT, comments TEXT, created_at VARCHAR(20))`,
		`CREATE TABLE IF NOT EXISTS issues (id SERIAL PRIMARY KEY, team_id INT, type VARCHAR(40), message TEXT, status VARCHAR(20),
			handled_by VARCHAR(80), admin_note TEXT, created_at VARCHAR(20), updated_at VARCHAR(20))`,
		`CREATE TABLE IF NOT EXISTS emergencies (id SERIAL PRIMARY KEY, team_id INT, message TEXT, location VARCHAR(160), status VARCHAR(20),
			assigned_to VARCHAR(80), assigned_at VARCHAR(20), tried TEXT DEFAULT '', acked_by VARCHAR(80), created_at VARCHAR(20), acked_at VARCHAR(20))`,
		`CREATE TABLE IF NOT EXISTS volunteers (name VARCHAR(80) PRIMARY KEY, last_seen VARCHAR(20))`,
		`CREATE TABLE IF NOT EXISTS admin_sessions (token VARCHAR(64) PRIMARY KEY, expires_at VARCHAR(20))`,
		`CREATE TABLE IF NOT EXISTS booth_map (id SERIAL PRIMARY KEY, name_key VARCHAR(160), booth VARCHAR(20))`,
		`CREATE TABLE IF NOT EXISTS wifi_vouchers (id SERIAL PRIMARY KEY, username VARCHAR(80), password VARCHAR(80), team_id INT, assigned_at VARCHAR(20))`,
	}
	for _, s := range stmts {
		if _, err := db.Exec(s); err != nil {
			return err
		}
	}
	defaults := [][2]string{
		{"event_name", "AI TECH WORKSHOP 2026"},
		{"event_tagline", "Innovate • Build • Present"},
		{"days", "2026-12-16,2026-12-17"},
		{"test_mode", "0"},
		{"public_url", ""},
		{"wifi_ssid", "AI-WORKSHOP"},
		{"wifi_pass", "build2026"},
		{"wifi_note", "Hall routers are near the stage."},
		{"wifi_mode", "voucher"},
		{"wifi_devices", "2"},
		{"wifi_login_url", ""},
		{"chief_sec", "On arrival, report at the Chief Secretary's Office reception desk (Ground floor, Main building).\nBring your team leader + school/office letter. Collect your ID tags and booth card."},
		{"meals", "Dec 16 | 07:30 | Breakfast | Dining Hall\nDec 16 | 10:30 | Tea & Snacks | Hall Lobby\nDec 16 | 12:30 | Lunch | Dining Hall\nDec 16 | 15:30 | Tea | Hall Lobby\nDec 16 | 19:30 | Dinner | Dining Hall\nDec 17 | 07:30 | Breakfast | Dining Hall\nDec 17 | 10:30 | Tea & Snacks | Hall Lobby\nDec 17 | 12:30 | Lunch | Dining Hall"},
		{"accommodation", "Night of Dec 16 — accommodation provided for teams from outstation.\nBoys: Block A hostel • Girls: Block B hostel (separate wardens).\nCheck-in from 18:00. Bring your ID tag. Lights out 22:30."},
		{"helplines", "Event Coordinator | Overall help | 0770000001\nAccommodation Desk | Rooms & hostel | 0770000002\nFood Desk | Meals | 0770000003\nTech Support | WiFi / power / equipment | 0770000004\nMedical | First aid | 0770000005"},
		{"announcement", "Welcome builders! Opening ceremony starts at 09:00 in the Main Hall."},
		{"volunteer_pin", "2026"},
		{"sos_timeout", "45"},
		{"booth_text", ""},
		{"self_register", "0"},
	}
	dedupeTeams()
	db.Exec(`CREATE UNIQUE INDEX IF NOT EXISTS teams_name_key ON teams ((regexp_replace(lower(name), '[^a-z0-9]', '', 'g')))`)
	seedRoster()
	var vals []string
	var args []any
	for i, d := range defaults {
		vals = append(vals, fmt.Sprintf("($%d,$%d)", i*2+1, i*2+2))
		args = append(args, d[0], d[1])
	}
	if _, err := db.Exec(`INSERT INTO settings (k, v) VALUES `+strings.Join(vals, ",")+` ON CONFLICT (k) DO NOTHING`, args...); err != nil {
		return err
	}
	return nil
}

// Team list from AI-Horizon_Team-Names_A4.pdf — loaded once into an empty database.
var rosterNames = []string{
	"ECO GUARD TEAM", "InnovateX", "MCC Techies", "QUANTUM QUESTERS",
	"Robo coders", "Robo Titans", "Sineth Nimsara", "Smart Firefighting Robot",
	"SMC Inventers", "Stephen Ragel", "TEAM AQUANEX", "Team iot warrios",
	"Tech Avengers", "Tech Gladiator", "Tech Solo", "Vintech",
	"Watch Pro", "ZIMBA", "BioGenix", "Gas Safe Box",
	"IntelliCore", "Nexora", "NexTech", "PentraX",
	"Solvix", "TechGenZ", "Zatroz", "Cyber Bro",
	"Eastern Falcons", "MATRIX", "mymindcretion", ".NET 14",
	"SPM", "Team SAID", "Veyqon", "Vive on AI",
	"Batticaloa Municipal Council", "Batticaloa Public Library", "Chomeeswara", "SmartStaff",
}

// dedupeTeams removes extra copies of the same team name that are still empty
// (no phone, no attendance/feedback/tickets/SOS). Registered teams are never touched.
func dedupeTeams() int {
	r, err := db.Exec(`DELETE FROM teams t WHERE COALESCE(t.phone, '') = ''
		AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.team_id = t.id)
		AND NOT EXISTS (SELECT 1 FROM feedback f WHERE f.team_id = t.id)
		AND NOT EXISTS (SELECT 1 FROM issues i WHERE i.team_id = t.id)
		AND NOT EXISTS (SELECT 1 FROM emergencies e WHERE e.team_id = t.id)
		AND EXISTS (SELECT 1 FROM teams o WHERE o.id <> t.id
			AND regexp_replace(lower(o.name), '[^a-z0-9]', '', 'g') = regexp_replace(lower(t.name), '[^a-z0-9]', '', 'g')
			AND (COALESCE(o.phone, '') <> '' OR o.id < t.id))`)
	if err != nil {
		fmt.Println("  ! dedupe:", err)
		return 0
	}
	n, _ := r.RowsAffected()
	if n > 0 {
		db.Exec(`UPDATE wifi_vouchers SET team_id = NULL, assigned_at = NULL WHERE team_id IS NOT NULL AND team_id NOT IN (SELECT id FROM teams)`)
		fmt.Printf("  ✔ Removed %d duplicate team(s)\n", n)
	}
	return int(n)
}

func seedRoster() {
	var seeded int
	db.QueryRow(`SELECT COUNT(*) FROM settings WHERE k = 'roster_seeded'`).Scan(&seeded)
	if seeded > 0 {
		return
	}
	// one server copy at a time (Vercel can start several at once)
	conn, err := db.Conn(context.Background())
	if err != nil {
		return
	}
	defer conn.Close()
	conn.ExecContext(context.Background(), `SELECT pg_advisory_lock(770011)`)
	defer conn.ExecContext(context.Background(), `SELECT pg_advisory_unlock(770011)`)
	db.QueryRow(`SELECT COUNT(*) FROM settings WHERE k = 'roster_seeded'`).Scan(&seeded)
	if seeded > 0 {
		return
	}
	added := importRoster(strings.Join(rosterNames, "\n")) // skips names already there
	db.Exec(`INSERT INTO settings (k, v) VALUES ('roster_seeded', '1') ON CONFLICT (k) DO NOTHING`)
	fmt.Printf("  ✔ Team list ready (%d added)\n", added)
}

// importRoster adds teams (one per line: "Team name" or "Team name | category") that aren't in the DB yet.
// All new teams go in with one INSERT, so it is fast even when the database is far away.
func importRoster(text string) int {
	valid := map[string]bool{"individual": true, "school": true, "open": true, "government": true}
	existing := map[string]bool{}
	for _, r := range queryMaps(`SELECT name FROM teams`) {
		existing[nameKey(toStr(r["name"]))] = true
	}
	var nb int
	db.QueryRow(`SELECT COUNT(*) FROM booth_map`).Scan(&nb)
	var vals []string
	var args []any
	for _, line := range strings.Split(strings.ReplaceAll(text, "\r", ""), "\n") {
		parts := strings.Split(line, "|")
		name := strings.TrimSpace(parts[0])
		key := nameKey(name)
		if name == "" || key == "" || existing[key] {
			continue
		}
		existing[key] = true
		cat := ""
		if len(parts) > 1 && valid[strings.ToLower(strings.TrimSpace(parts[1]))] {
			cat = strings.ToLower(strings.TrimSpace(parts[1]))
		}
		booth := ""
		if nb > 0 {
			booth = boothFor(name)
		}
		n := len(args)
		vals = append(vals, fmt.Sprintf("($%d,$%d,$%d,$%d,$%d,1,$%d)", n+1, n+2, n+3, n+4, n+5, n+6))
		args = append(args, "TMP"+randHex(6), randHex(24), name, cat, booth, now())
	}
	if len(vals) == 0 {
		return 0
	}
	added := dbExec(`INSERT INTO teams (code, token, name, category, booth, members, created_at) VALUES `+strings.Join(vals, ",")+` ON CONFLICT DO NOTHING`, args...)
	dbExec(`UPDATE teams SET code = (CASE category WHEN 'individual' THEN 'IND' WHEN 'school' THEN 'SCH' WHEN 'open' THEN 'OPN'
		WHEN 'government' THEN 'GOV' ELSE 'TM' END) || '-' || LPAD(id::text, 3, '0') WHERE code LIKE 'TMP%' AND LENGTH(code) = 15`)
	return int(added)
}

/* ---------- generic query helpers (rows as maps, like PHP fetchAll) ---------- */

func queryRows(q string, args ...any) ([]string, [][]any, error) {
	rows, err := db.Query(q, args...)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	cols, _ := rows.Columns()
	var out [][]any
	for rows.Next() {
		vals := make([]any, len(cols))
		ptrs := make([]any, len(cols))
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		if err := rows.Scan(ptrs...); err != nil {
			return nil, nil, err
		}
		for i, v := range vals {
			if b, ok := v.([]byte); ok {
				vals[i] = string(b)
			}
		}
		out = append(out, vals)
	}
	return cols, out, rows.Err()
}

type M = map[string]any

func queryMaps(q string, args ...any) []M {
	cols, rows, err := queryRows(q, args...)
	if err != nil {
		panic(err)
	}
	list := make([]M, 0, len(rows))
	for _, r := range rows {
		m := M{}
		for i, c := range cols {
			m[c] = r[i]
		}
		list = append(list, m)
	}
	return list
}

func queryOne(q string, args ...any) M {
	l := queryMaps(q, args...)
	if len(l) == 0 {
		return nil
	}
	return l[0]
}

func dbExec(q string, args ...any) int64 {
	r, err := db.Exec(q, args...)
	if err != nil {
		panic(err)
	}
	n, _ := r.RowsAffected()
	return n
}

func settings() map[string]string {
	s := map[string]string{}
	for _, r := range queryMaps(`SELECT k, v FROM settings`) {
		s[fmt.Sprint(r["k"])] = toStr(r["v"])
	}
	return s
}

func publicSettings() map[string]string {
	s := settings()
	delete(s, "volunteer_pin")
	delete(s, "booth_text")
	return s
}

func setSetting(k, v string) {
	dbExec(`INSERT INTO settings (k, v) VALUES ($1, $2) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v`, k, v)
}

/* ---------- small utils ---------- */

var loc *time.Location

func now() string   { return time.Now().In(loc).Format("2006-01-02 15:04:05") }
func today() string { return time.Now().In(loc).Format("2006-01-02") }
func ago(sec int) string {
	return time.Now().In(loc).Add(-time.Duration(sec) * time.Second).Format("2006-01-02 15:04:05")
}

var nonAlnum = regexp.MustCompile(`[^a-z0-9]+`)

func nameKey(s string) string { return nonAlnum.ReplaceAllString(strings.ToLower(s), "") }

func toStr(v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	case []byte:
		return string(x)
	case float64:
		if x == float64(int64(x)) {
			return fmt.Sprint(int64(x))
		}
		return fmt.Sprint(x)
	default:
		return fmt.Sprint(x)
	}
}
