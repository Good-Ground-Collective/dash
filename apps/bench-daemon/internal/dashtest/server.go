// Package dashtest is a fake Dash for tests: it answers the device-code flow,
// the bench config request, the bench report routes, the harness update routes,
// the task routes, and the heartbeat batch, mailbox, inbox, artifact upload and
// mission routes the way Mission Control does.
package dashtest

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

// Answer is one reply to a poll for the key.
type Answer struct {
	Status int
	Body   string

	// RetryAfter is the Retry-After header's value, when not empty.
	RetryAfter string
}

// Pending is the answer while nobody has approved the code.
func Pending() Answer {
	return Answer{Status: http.StatusBadRequest, Body: `{"error":"authorization_pending","error_description":"waiting"}`}
}

// SlowDown asks the bench to poll less often.
func SlowDown() Answer {
	return Answer{Status: http.StatusBadRequest, Body: `{"error":"slow_down","error_description":"slow down"}`}
}

// TooManyRequests is Mission Control's rate limiter refusing a poll: a bare 429
// with no flow error. A non-empty retryAfter is sent as the Retry-After header.
func TooManyRequests(retryAfter string) Answer {
	return Answer{Status: http.StatusTooManyRequests, Body: `{"message":"Too many requests. Please try again later."}`, RetryAfter: retryAfter}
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

	// OtherAPIKeys are further keys the heartbeat route accepts, each storing
	// heartbeats of its own the way Mission Control keeps them per key.
	OtherAPIKeys []string

	// HarnessUpdates says whether the bench key holds the harness update
	// permission. Without it the command routes answer 403, as Mission Control does.
	HarnessUpdates bool

	// WithoutCompleteLink makes the code answer leave out verification_uri_complete.
	WithoutCompleteLink bool

	// MailboxBodyLimit, when set, makes the mailbox route answer 413 to a
	// request body over that many bytes, as Mission Control does.
	MailboxBodyLimit int

	// ConfigStatus, when set, replaces the bench config answer with that status.
	ConfigStatus int

	// PersonalCredentials, when set, are what the run-credentials route answers,
	// as a personal run's, for a task with no agent that was given none.
	PersonalCredentials *dash.RunCredentials
}

// Server is a running fake Dash.
type Server struct {
	*httptest.Server

	options Options

	mu             sync.Mutex
	polls          int
	outage         bool
	configOutage   bool
	configRefusals int
	reports        reportStore
	commands       commandStore
	tasks          taskStore
	mailbox        mailboxStore
	answers        answerStore
	artifacts      artifactStore
	stops          stopStore
	missions       missionStore
	memory         memoryStore
	deliveries     []ReceivedHeartbeat
	stored         map[storedHeartbeat]bool
	rows           []ReceivedHeartbeat
	reporters      []string
	heartbeats     []string
}

// ReceivedHeartbeat is a heartbeat's session and seq.
type ReceivedHeartbeat struct {
	SessionID string
	Seq       int
}

// storedHeartbeat identifies a heartbeat the way Mission Control dedupes
// them: by the key that reported it, its session and its seq.
type storedHeartbeat struct {
	key      string
	received ReceivedHeartbeat
}

// New starts a fake Dash that stops when the test ends.
func New(t *testing.T, options Options) *Server {
	t.Helper()

	server := &Server{options: options, stored: map[storedHeartbeat]bool{}}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/auth/device/code", server.handleCode)
	mux.HandleFunc("POST /api/auth/bench-pairing/key", server.handleKey)
	mux.HandleFunc("GET /api/benches/{benchID}/config", server.handleConfig)
	mux.HandleFunc("POST /api/benches/{benchID}/info", server.handleInfo)
	mux.HandleFunc("POST /api/benches/{benchID}/metrics", server.handleMetrics)
	mux.HandleFunc("POST /api/benches/{benchID}/processes", server.handleProcesses)
	mux.HandleFunc("POST /api/benches/{benchID}/harnesses", server.handleHarnesses)
	mux.HandleFunc("GET /api/benches/{benchID}/commands", server.handleCommands)
	mux.HandleFunc("POST /api/benches/{benchID}/commands/results", server.handleCommandResult)
	mux.HandleFunc("GET /api/benches/{benchID}/tasks", server.handleTasks)
	mux.HandleFunc("POST /api/benches/{benchID}/tasks/{taskID}/claim", server.handleTaskClaim)
	mux.HandleFunc("POST /api/benches/{benchID}/tasks/{taskID}/lease", server.handleTaskLease)
	mux.HandleFunc("POST /api/benches/{benchID}/tasks/{taskID}/run-credentials", server.handleTaskRunCredentials)
	mux.HandleFunc("POST /api/benches/{benchID}/tasks/{taskID}/updates", server.handleTaskUpdate)
	mux.HandleFunc("POST /api/benches/{benchID}/tasks/{taskID}/result", server.handleTaskResult)
	mux.HandleFunc("GET /api/benches/{benchID}/tasks/{taskID}/messages", server.handleChatMessages)
	mux.HandleFunc("POST /api/benches/{benchID}/tasks/{taskID}/messages/ack", server.handleChatAck)
	mux.HandleFunc("POST /api/benches/{benchID}/tasks/{taskID}/transcript", server.handleChatTranscript)
	mux.HandleFunc("POST /api/benches/{benchID}/tasks/{taskID}/deltas", server.handleChatDeltas)
	mux.HandleFunc("GET /api/benches/{benchID}/tasks/{taskID}/images/{sha256}", server.handleChatImage)
	mux.HandleFunc("PUT /api/benches/{benchID}/tasks/{taskID}/session-options", server.handleChatSessionOptions)
	mux.HandleFunc("POST /api/agents/{reporterName}/heartbeats/batch", server.handleHeartbeatBatch)
	mux.HandleFunc("POST /api/agents/{reporterName}/mailbox", server.handleMailbox)
	mux.HandleFunc("GET /api/agents/{reporterName}/inbox", server.handleAnswers)
	mux.HandleFunc("POST /api/agents/{reporterName}/inbox/ack", server.handleAnswerAck)
	mux.HandleFunc("PUT /api/agents/{reporterName}/artifacts/{sha256}", server.handleArtifactUpload)
	mux.HandleFunc("HEAD /api/agents/{reporterName}/artifacts/{sha256}", server.handleArtifactHead)
	mux.HandleFunc("GET /api/agents/{reporterName}/mailbox/stops", server.handleStops)
	mux.HandleFunc("POST /api/agents/{reporterName}/mailbox/stops/ack", server.handleStopAck)
	mux.HandleFunc("GET /api/agents/{reporterName}/presence", server.handlePresence)
	mux.HandleFunc("POST /api/agents/{reporterName}/missions", server.handleMission)
	mux.HandleFunc("GET /api/agents/{reporterName}/missions/memory", server.handleMissionMemory)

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
	complete := fmt.Sprintf(`,"verification_uri_complete":%q`, s.URL+"/pair?user_code=KXQF7HPM")
	if s.options.WithoutCompleteLink {
		complete = ""
	}
	_, _ = fmt.Fprintf(w, `{"device_code":"device-secret","user_code":"kxqf7hpm","verification_uri":%q%s,"expires_in":900,"interval":5}`,
		s.URL+"/pair", complete)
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
	if answer.RetryAfter != "" {
		w.Header().Set("Retry-After", answer.RetryAfter)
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
	if s.refuseConfig() {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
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
	s.noteConfigRequest(r)
	w.Header().Set("ETag", configETag)
	if r.Header.Get("If-None-Match") == configETag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	_, _ = w.Write([]byte(`{"schemaVersion":"1.0","kind":"bench.config","id":"6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f","emittedAt":"2026-11-27T09:30:00Z","payload":{"watchList":["claude","codex"],"samplingIntervalSeconds":30}}`))
}

// SetConfigOutage makes the config route answer 503 while on, as a Dash that
// cannot be reached does. The other routes are not affected.
func (s *Server) SetConfigOutage(on bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.configOutage = on
}

// refuseConfig reports whether the config route is in an outage, and counts
// the request if so.
func (s *Server) refuseConfig() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.configOutage {
		s.configRefusals++
	}
	return s.configOutage
}

// ConfigRefusals is how many config requests the config outage has refused.
func (s *Server) ConfigRefusals() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.configRefusals
}

// SetOutage makes the heartbeat batch route answer 503 while on, as Mission
// Control does when it is down, and keep nothing.
func (s *Server) SetOutage(on bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.outage = on
}

// Heartbeats are the heartbeats stored so far, in the order they were first
// received. One that arrives again under the same key is not stored again; the
// same one under another key is stored as a row of its own.
func (s *Server) Heartbeats() []ReceivedHeartbeat {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.rows)
}

// Deliveries counts every heartbeat received, including ones Mission Control
// had already stored and answered as duplicates.
func (s *Server) Deliveries() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.deliveries)
}

// HeartbeatEnvelopes are the heartbeats received, as they were sent, oldest
// first.
func (s *Server) HeartbeatEnvelopes() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.heartbeats)
}

// Reporters are the reporter names the batches were sent under, one per batch.
func (s *Server) Reporters() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.reporters)
}

func (s *Server) handleHeartbeatBatch(w http.ResponseWriter, r *http.Request) {
	key, bearer := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !bearer || (key != s.options.APIKey && !slices.Contains(s.options.OtherAPIKeys, key)) {
		w.WriteHeader(http.StatusForbidden)
		return
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if s.outage {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}

	var body struct {
		Heartbeats []json.RawMessage `json:"heartbeats"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}

	s.reporters = append(s.reporters, r.PathValue("reporterName"))
	results := make([]string, 0, len(body.Heartbeats))
	for _, raw := range body.Heartbeats {
		s.heartbeats = append(s.heartbeats, string(raw))
		var item struct {
			Payload struct {
				SessionID string `json:"sessionId"`
				Seq       *int   `json:"seq"`
			} `json:"payload"`
		}
		if err := json.Unmarshal(raw, &item); err != nil || item.Payload.Seq == nil {
			results = append(results, `{"outcome":"invalid","issues":[{"path":"payload.seq","message":"required"}]}`)
			continue
		}

		received := ReceivedHeartbeat{SessionID: item.Payload.SessionID, Seq: *item.Payload.Seq}
		s.deliveries = append(s.deliveries, received)
		row := storedHeartbeat{key: key, received: received}
		if s.stored[row] {
			results = append(results, `{"outcome":"duplicate"}`)
			continue
		}
		s.stored[row] = true
		s.rows = append(s.rows, received)
		results = append(results, `{"outcome":"created"}`)
	}
	_, _ = fmt.Fprintf(w, `{"results":[%s]}`, strings.Join(results, ","))
}
