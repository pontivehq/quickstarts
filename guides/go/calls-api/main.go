package main

import (
	"cmp"
	"context"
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
	// Configured from the PONTIVE_* variables. Sign-in also asks for your API's
	// read scope, so the session's access token is addressed to it.
	auth, err := serverauth.New(serverauth.Config{
		API: &serverauth.API{Resource: os.Getenv("PONTIVE_API_IDENTIFIER"), Scopes: []string{"read"}},
	})
	if err != nil {
		log.Fatal(err)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		_ = home.Execute(w, serverauth.SessionFrom(r.Context()))
	})
	// Signed in only: a page load is sent to sign in and back, anything else gets a 401.
	mux.Handle("GET /account", auth.RequireSession(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		session := serverauth.SessionFrom(r.Context())
		api, err := callAPI(r.Context(), session.AccessToken)
		if err != nil {
			log.Printf("calling your API: %v", err)
			http.Error(w, "your API did not answer", http.StatusBadGateway)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"user": map[string]string{"id": session.User.ID, "email": session.User.Email},
			"api":  api,
		})
	})))

	addr := "localhost:" + cmp.Or(os.Getenv("PORT"), "3000")
	log.Printf("Listening on http://%s", addr)
	// The middleware serves /api/auth/login, /api/auth/callback and /api/auth/logout,
	// and keeps the session current for every other route.
	srv := &http.Server{Addr: addr, Handler: auth.Middleware(mux), ReadHeaderTimeout: 10 * time.Second}
	log.Fatal(srv.ListenAndServe())
}

// callAPI calls your API as the signed-in user, with the session's access token.
func callAPI(ctx context.Context, accessToken string) (any, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, os.Getenv("API_URL")+"/api/data", nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return map[string]int{"status": res.StatusCode}, nil
	}
	var answer any
	err = json.NewDecoder(res.Body).Decode(&answer)
	return answer, err
}
