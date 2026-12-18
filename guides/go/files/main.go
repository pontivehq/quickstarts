package main

import (
	"cmp"
	"encoding/json"
	"html/template"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/pontivehq/pontive-go/serverauth"
)

// html/template escapes what it prints.
var home = template.Must(template.New("home").Parse(`{{if .}}
<p>Signed in as {{.User.Email}}</p>
<p><a href="/account">Account</a></p>
<form method="post" action="/api/auth/logout"><button>Sign out</button></form>
{{else}}
<form action="/api/auth/login"><button>Sign in</button></form>
{{end}}`))

func main() {
	// Configured from the PONTIVE_* variables.
	auth, err := serverauth.New(serverauth.Config{})
	if err != nil {
		log.Fatal(err)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		_ = home.Execute(w, serverauth.SessionFrom(r.Context()))
	})
	// Signed in only: a page load is sent to sign in and back, anything else gets a 401.
	mux.Handle("GET /account", auth.RequireSession(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user := serverauth.SessionFrom(r.Context()).User
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"id": user.ID, "email": user.Email})
	})))

	addr := "localhost:" + cmp.Or(os.Getenv("PORT"), "3000")
	log.Printf("Listening on http://%s", addr)
	// The middleware serves /api/auth/login, /api/auth/callback and /api/auth/logout,
	// and keeps the session current for every other route.
	srv := &http.Server{Addr: addr, Handler: auth.Middleware(mux), ReadHeaderTimeout: 10 * time.Second}
	log.Fatal(srv.ListenAndServe())
}
