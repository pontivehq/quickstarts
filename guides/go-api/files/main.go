package main

import (
	"cmp"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/pontivehq/pontive-go/resourceserver"
)

func main() {
	// Checks access tokens issued for this API: their signature, issuer, audience and expiry.
	api, err := resourceserver.New(resourceserver.Config{
		Issuers:  []string{os.Getenv("PONTIVE_ISSUER")},
		Resource: os.Getenv("PONTIVE_API_IDENTIFIER"),
	})
	if err != nil {
		log.Fatal(err)
	}

	mux := http.NewServeMux()
	// No token or a bad one: 401. A token without the read scope: 403.
	readers := api.RequireBearer(resourceserver.BearerOptions{Scopes: []string{"read"}})
	mux.Handle("GET /api/data", readers(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		caller := resourceserver.PrincipalFrom(r.Context())
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"caller": caller.Sub, "organization": caller.OrgID})
	})))

	addr := "localhost:" + cmp.Or(os.Getenv("PORT"), "4000")
	log.Printf("API listening on http://%s", addr)
	// WellKnown serves the API's metadata, for clients that discover it.
	srv := &http.Server{Addr: addr, Handler: api.WellKnown(mux), ReadHeaderTimeout: 10 * time.Second}
	log.Fatal(srv.ListenAndServe())
}
