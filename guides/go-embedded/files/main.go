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
<a href="/login">Sign in</a>
{{end}}`))

// A page with one of Pontive's widgets, loaded from the CDN. The provider takes
// the server's props, with the browser SDK, which in server mode only runs the flow.
var widgetPage = template.Must(template.New("widget").Parse(`<!doctype html>
<meta charset="utf-8">
<pont-provider id="pontive">
  {{if eq .Widget "signup"}}<pont-signup></pont-signup>{{else}}<pont-signin></pont-signin>{{end}}
</pont-provider>
<script type="module">
  import { loadWebComponents } from "https://cdn.jsdelivr.net/npm/@pontive/pontkit-loader@1.33.39/+esm";
  import { Auth } from "https://cdn.jsdelivr.net/npm/@pontive/oidc-client@1.17.6/+esm";

  const props = {{.Props}};
  await loadWebComponents({ domain: props.domain });
  Object.assign(document.getElementById("pontive"), props, { sdk: Auth });
</script>`))

func main() {
	// Configured from the PONTIVE_* variables. People sign in on your own
	// /login and /signup pages, with Pontive's widgets.
	auth, err := serverauth.New(serverauth.Config{SignInPath: "/login", SignUpPath: "/signup"})
	if err != nil {
		log.Fatal(err)
	}

	// Your sign-in and sign-up pages: the widget signs people in here, and the browser never holds a token.
	widget := func(name string) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if serverauth.SessionFrom(r.Context()) != nil {
				http.Redirect(w, r, "/", http.StatusSeeOther)
				return
			}
			_ = widgetPage.Execute(w, map[string]any{"Widget": name, "Props": auth.ProviderProps()})
		}
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		_ = home.Execute(w, serverauth.SessionFrom(r.Context()))
	})
	mux.HandleFunc("GET /login", widget("signin"))
	mux.HandleFunc("GET /signup", widget("signup"))
	// Signed in only: a page load is sent to sign in and back, anything else gets a 401.
	mux.Handle("GET /account", auth.RequireSession(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user := serverauth.SessionFrom(r.Context()).User
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"id": user.ID, "email": user.Email})
	})))

	addr := "localhost:" + cmp.Or(os.Getenv("PORT"), "3000")
	log.Printf("Listening on http://%s", addr)
	// The middleware serves /api/auth/login, /api/auth/callback and /api/auth/logout,
	// forwards the widgets' calls under /api/auth/v1/frontend, and keeps the session
	// current for every other route.
	srv := &http.Server{Addr: addr, Handler: auth.Middleware(mux), ReadHeaderTimeout: 10 * time.Second}
	log.Fatal(srv.ListenAndServe())
}
