// Package dashtest is a fake Dash for tests: it answers the device-code flow
// and the bench config request the way Mission Control does.
package dashtest

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
)

// Answer is one reply to a poll for the key.
type Answer struct {
	Status int
	Body   string
}

// Pending is the answer while nobody has approved the code.
func Pending() Answer {
	return Answer{Status: http.StatusBadRequest, Body: `{"error":"authorization_pending","error_description":"waiting"}`}
}

// SlowDown asks the bench to poll less often.
func SlowDown() Answer {
	return Answer{Status: http.StatusBadRequest, Body: `{"error":"slow_down","error_description":"slow down"}`}
}

// Denied is the answer after the person refuses the code.
func Denied() Answer {
	return Answer{Status: http.StatusBadRequest, Body: `{"error":"access_denied","error_description":"denied"}`}
}

// Expired is the answer once the code has run out.
func Expired() Answer {
	return Answer{Status: http.StatusBadRequest, Body: `{"error":"expired_token","error_description":"expired"}`}
}

// Options says how the fake Dash behaves.
type Options struct {
	// PollAnswers are given to successive polls; the last repeats. With none,
	// the first poll is approved.
	PollAnswers []Answer

	APIKey  string
	BenchID string
	Rotated bool

	// ConfigStatus, when set, replaces the bench config answer with that status.
	ConfigStatus int
}

// Server is a running fake Dash.
type Server struct {
	*httptest.Server

	options Options

	mu    sync.Mutex
	polls int
}

// New starts a fake Dash that stops when the test ends.
func New(t *testing.T, options Options) *Server {
	t.Helper()

	server := &Server{options: options}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/auth/device/code", server.handleCode)
	mux.HandleFunc("POST /api/auth/bench-pairing/key", server.handleKey)
	mux.HandleFunc("GET /api/benches/{benchID}/config", server.handleConfig)

	server.Server = httptest.NewServer(mux)
	t.Cleanup(server.Close)
	return server
}

// Polls is how many times the bench has asked for its key.
func (s *Server) Polls() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.polls
}

func (s *Server) handleCode(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ClientID string `json:"client_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.ClientID != "dash-bench-daemon" {
		http.Error(w, `{"error":"invalid_client"}`, http.StatusBadRequest)
		return
	}
	_, _ = fmt.Fprintf(w, `{"device_code":"device-secret","user_code":"kxqf7hpm","verification_uri":%q,"verification_uri_complete":%q,"expires_in":900,"interval":5}`,
		s.URL+"/pair", s.URL+"/pair?user_code=KXQF7HPM")
}

func (s *Server) handleKey(w http.ResponseWriter, r *http.Request) {
	var body struct {
		GrantType  string `json:"grant_type"`
		DeviceCode string `json:"device_code"`
		ClientID   string `json:"client_id"`
	}
	err := json.NewDecoder(r.Body).Decode(&body)
	if err != nil || body.GrantType != "urn:ietf:params:oauth:grant-type:device_code" ||
		body.ClientID != "dash-bench-daemon" || body.DeviceCode != "device-secret" {
		http.Error(w, `{"error":"invalid_grant","error_description":"unknown code"}`, http.StatusBadRequest)
		return
	}

	s.mu.Lock()
	index := s.polls
	s.polls++
	s.mu.Unlock()

	if len(s.options.PollAnswers) == 0 {
		s.writeApproval(w)
		return
	}
	answer := s.options.PollAnswers[min(index, len(s.options.PollAnswers)-1)]
	if answer.Status == http.StatusOK {
		s.writeApproval(w)
		return
	}
	w.WriteHeader(answer.Status)
	_, _ = w.Write([]byte(answer.Body))
}

// Approved is the answer once the person approves the code.
func Approved() Answer { return Answer{Status: http.StatusOK} }

func (s *Server) writeApproval(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "no-store")
	_, _ = fmt.Fprintf(w, `{"apiKey":%q,"benchId":%q,"scopes":["benches:report"],"rotated":%t}`,
		s.options.APIKey, s.options.BenchID, s.options.Rotated)
}

func (s *Server) handleConfig(w http.ResponseWriter, r *http.Request) {
	if s.options.ConfigStatus != 0 {
		w.WriteHeader(s.options.ConfigStatus)
		return
	}
	if r.Header.Get("Authorization") != "Bearer "+s.options.APIKey || r.PathValue("benchID") != s.options.BenchID {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	if r.URL.Query().Get("os") == "" {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	_, _ = w.Write([]byte(`{"schemaVersion":"1.0","kind":"bench.config","id":"6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f","emittedAt":"2026-11-27T09:30:00Z","payload":{"watchList":["claude","codex"],"samplingIntervalSeconds":30}}`))
}
