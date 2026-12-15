package main

import (
	"embed"
	"encoding/json"
	"fmt"
	"html"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path"
	"runtime"
	"strings"
	"time"
	_ "time/tzdata" // timezone data built in (Windows has none)
)

//go:embed *.html *.js *.css
var webFS embed.FS // all page files sit next to main.go (no folders needed)

type Config struct {
	Port          string `json:"port"`
	DatabaseURL   string `json:"database_url"`
	AdminPassword string `json:"admin_password"`
	Timezone      string `json:"timezone"`
	OpenBrowser   bool   `json:"open_browser"`
}

var cfg = Config{
	Port:          "8080",
	DatabaseURL:   "postgres://postgres:postgres@localhost:5432/ai_workshop_hub?sslmode=disable",
	AdminPassword: "admin@2026",
	Timezone:      "Asia/Colombo",
	OpenBrowser:   true,
}

func loadConfig() {
	const path = "config.json"
	b, err := os.ReadFile(path)
	if err != nil {
		out, _ := json.MarshalIndent(cfg, "", "  ")
		os.WriteFile(path, out, 0644)
		fmt.Println("  ✔ Created config.json — edit it to change the DB password / admin password")
	} else if err := json.Unmarshal(b, &cfg); err != nil {
		fatal("config.json is not valid JSON: " + err.Error())
	}
	if v := os.Getenv("DATABASE_URL"); v != "" {
		cfg.DatabaseURL = v
	}
	if v := os.Getenv("PORT"); v != "" {
		cfg.Port = v
	}
	if v := os.Getenv("ADMIN_PASSWORD"); v != "" {
		cfg.AdminPassword = v
	}
}

func fatal(msg string) {
	fmt.Println("\n  ✖ " + msg)
	fmt.Println("\n  Press Enter to close…")
	fmt.Scanln()
	os.Exit(1)
}

func lanIPs() []string {
	var ips []string
	ifaces, _ := net.Interfaces()
	for _, i := range ifaces {
		if i.Flags&net.FlagUp == 0 || i.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, _ := i.Addrs()
		for _, a := range addrs {
			if n, ok := a.(*net.IPNet); ok && n.IP.To4() != nil && !n.IP.IsLinkLocalUnicast() {
				ips = append(ips, n.IP.String())
			}
		}
	}
	return ips
}

func lanAddr() string {
	ips := lanIPs()
	// prefer typical WiFi/LAN ranges
	for _, ip := range ips {
		if strings.HasPrefix(ip, "192.168.") || strings.HasPrefix(ip, "10.") || strings.HasPrefix(ip, "172.") {
			return ip + ":" + cfg.Port
		}
	}
	if len(ips) > 0 {
		return ips[0] + ":" + cfg.Port
	}
	return ""
}

/* ---------- pages (HTML with a few placeholders filled in) ---------- */

func page(name string, extra map[string]string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if rec := recover(); rec != nil {
				http.Error(w, fmt.Sprint("Server error: ", rec), 500)
			}
		}()
		b, err := webFS.ReadFile(name)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		s := publicSettings()
		ev, _ := json.Marshal(s) // json.Marshal escapes < > & so it is safe inside <script>
		out := strings.NewReplacer(
			"{{TITLE}}", html.EscapeString(s["event_name"]),
			"{{TAGLINE}}", html.EscapeString(s["event_tagline"]),
			"{{EVENT_JSON}}", string(ev),
		).Replace(string(b))
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Write([]byte(out))
	}
}

func main() {
	fmt.Println(`
   █████╗ ██╗    ██╗  ██╗██╗   ██╗██████╗
  ██╔══██╗██║    ██║  ██║██║   ██║██╔══██╗
  ███████║██║    ███████║██║   ██║██████╔╝
  ██╔══██║██║    ██╔══██║██║   ██║██╔══██╗
  ██║  ██║██║    ██║  ██║╚██████╔╝██████╔╝
  ╚═╝  ╚═╝╚═╝    ╚═╝  ╚═╝ ╚═════╝ ╚═════╝   AI WORKSHOP HUB`)
	loadConfig()
	var err error
	if loc, err = time.LoadLocation(cfg.Timezone); err != nil {
		loc = time.Local
	}
	fmt.Println("  … Connecting to PostgreSQL")
	if err := openDB(cfg.DatabaseURL); err != nil {
		fatal("Cannot connect to PostgreSQL: " + err.Error() +
			"\n\n    • Is PostgreSQL installed and running?" +
			"\n    • Is the password in config.json → database_url correct?" +
			"\n      (format: postgres://USER:PASSWORD@localhost:5432/ai_workshop_hub?sslmode=disable)")
	}
	fmt.Println("  ✔ Database ready")

	mux := http.NewServeMux()
	// /assets/css/theme.css → theme.css, /assets/js/app.js → app.js
	mux.HandleFunc("/assets/", func(w http.ResponseWriter, r *http.Request) {
		name := path.Base(r.URL.Path)
		ext := path.Ext(name)
		if ext != ".js" && ext != ".css" {
			http.NotFound(w, r)
			return
		}
		b, err := webFS.ReadFile(name)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		if ext == ".js" {
			w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
		} else {
			w.Header().Set("Content-Type", "text/css; charset=utf-8")
		}
		w.Header().Set("Cache-Control", "public, max-age=300")
		w.Write(b)
	})
	mux.HandleFunc("/api", apiHandler)
	mux.HandleFunc("/volunteer", page("volunteer.html", nil))
	mux.HandleFunc("/desk", page("desk.html", nil))
	mux.HandleFunc("/admin", func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, "/admin/", http.StatusFound) })
	mux.HandleFunc("/admin/", func(w http.ResponseWriter, r *http.Request) {
		if isAdmin(r) {
			page("admin.html", nil)(w, r)
		} else {
			page("login.html", nil)(w, r)
		}
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		page("index.html", nil)(w, r)
	})

	ln, err := net.Listen("tcp", ":"+cfg.Port)
	if err != nil {
		fatal("Port " + cfg.Port + " is busy. Close the other program or change \"port\" in config.json.")
	}
	fmt.Println("\n  ✔ SERVER RUNNING — keep this window open")
	fmt.Println("  ─────────────────────────────────────────────")
	fmt.Printf("  Admin (this laptop):  http://localhost:%s/admin/\n", cfg.Port)
	for _, ip := range lanIPs() {
		fmt.Printf("  Phones on WiFi:       http://%s:%s/\n", ip, cfg.Port)
	}
	fmt.Printf("  Volunteer console:    /volunteer\n")
	fmt.Printf("  Registration desk:    /desk\n")
	fmt.Println("  ─────────────────────────────────────────────")
	fmt.Println("  Press Ctrl+C to stop.")
	if cfg.OpenBrowser && os.Getenv("PORT") == "" { // not on a hosting server
		go openBrowser("http://localhost:" + cfg.Port + "/admin/")
	}
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	if err := srv.Serve(ln); err != nil {
		fatal(err.Error())
	}
}

func openBrowser(url string) {
	time.Sleep(600 * time.Millisecond)
	switch runtime.GOOS {
	case "windows":
		exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
	case "darwin":
		exec.Command("open", url).Start()
	default:
		exec.Command("xdg-open", url).Start()
	}
}
