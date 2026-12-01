package dashtest

import (
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"
)

const configETag = `"bench-config-1"`

// reportStore is what the fake Dash keeps of the bench's reports.
type reportStore struct {
	mu      sync.Mutex
	outage  bool
	stalled chan struct{}

	infos     []json.RawMessage
	processes []json.RawMessage
	harnesses []json.RawMessage
	metrics   []time.Time
	seen      map[time.Time]bool
	configs   []string
}

// SetReportsOutage makes the bench report routes (info, metrics, processes,
// harnesses) answer 503 while on, and keep nothing. The heartbeat route and
// the config route are not affected.
func (s *Server) SetReportsOutage(on bool) {
	s.reports.mu.Lock()
	defer s.reports.mu.Unlock()
	s.reports.outage = on
}

// StallMetrics makes the metrics route hold every request until the returned
// release func is called, as a Dash that is very slow to answer would.
func (s *Server) StallMetrics() (release func()) {
	stalled := make(chan struct{})
	s.reports.mu.Lock()
	s.reports.stalled = stalled
	s.reports.mu.Unlock()

	var once sync.Once
	return func() { once.Do(func() { close(stalled) }) }
}

// InfoMessages are the bench.info messages received, oldest first.
func (s *Server) InfoMessages() []json.RawMessage {
	return s.copyOf(func(r *reportStore) []json.RawMessage { return r.infos })
}

// ProcessesMessages are the bench.processes messages received, oldest first.
func (s *Server) ProcessesMessages() []json.RawMessage {
	return s.copyOf(func(r *reportStore) []json.RawMessage { return r.processes })
}

// HarnessesMessages are the bench.harnesses messages received, oldest first.
func (s *Server) HarnessesMessages() []json.RawMessage {
	return s.copyOf(func(r *reportStore) []json.RawMessage { return r.harnesses })
}

// MetricsSampledAt are the sample times stored so far, in the order first
// received. A sample sent again under the same time is not stored again, as
// Mission Control dedupes them.
func (s *Server) MetricsSampledAt() []time.Time {
	s.reports.mu.Lock()
	defer s.reports.mu.Unlock()
	return slices.Clone(s.reports.metrics)
}

// ConfigRequests are the If-None-Match values the config route received, one
// per request, empty when the request had none.
func (s *Server) ConfigRequests() []string {
	s.reports.mu.Lock()
	defer s.reports.mu.Unlock()
	return slices.Clone(s.reports.configs)
}

func (s *Server) copyOf(pick func(*reportStore) []json.RawMessage) []json.RawMessage {
	s.reports.mu.Lock()
	defer s.reports.mu.Unlock()
	return slices.Clone(pick(&s.reports))
}

func (s *Server) authorizedBench(w http.ResponseWriter, r *http.Request) bool {
	token, bearer := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !bearer || token != s.options.APIKey || r.PathValue("benchID") != s.options.BenchID {
		w.WriteHeader(http.StatusForbidden)
		return false
	}
	return true
}

func (s *Server) handleInfo(w http.ResponseWriter, r *http.Request) {
	s.keepReport(w, r, "bench.info", func(r *reportStore, body json.RawMessage) { r.infos = append(r.infos, body) })
}

func (s *Server) handleProcesses(w http.ResponseWriter, r *http.Request) {
	s.keepReport(w, r, "bench.processes", func(r *reportStore, body json.RawMessage) { r.processes = append(r.processes, body) })
}

func (s *Server) handleHarnesses(w http.ResponseWriter, r *http.Request) {
	s.keepReport(w, r, "bench.harnesses", func(r *reportStore, body json.RawMessage) { r.harnesses = append(r.harnesses, body) })
}

func (s *Server) keepReport(w http.ResponseWriter, r *http.Request, kind string, keep func(*reportStore, json.RawMessage)) {
	if !s.authorizedBench(w, r) {
		return
	}

	var body json.RawMessage
	var envelope struct {
		Kind string `json:"kind"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || json.Unmarshal(body, &envelope) != nil || envelope.Kind != kind {
		w.WriteHeader(http.StatusBadRequest)
		return
	}

	s.reports.mu.Lock()
	defer s.reports.mu.Unlock()
	if s.reports.outage {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	keep(&s.reports, body)
	_, _ = w.Write([]byte(`{}`))
}

func (s *Server) handleMetrics(w http.ResponseWriter, r *http.Request) {
	if !s.authorizedBench(w, r) {
		return
	}

	s.reports.mu.Lock()
	stalled := s.reports.stalled
	s.reports.mu.Unlock()
	if stalled != nil {
		select {
		case <-stalled:
		case <-r.Context().Done():
			return
		}
	}

	var body struct {
		Kind    string `json:"kind"`
		Payload struct {
			SampledAt time.Time `json:"sampledAt"`
		} `json:"payload"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Kind != "bench.metrics" || body.Payload.SampledAt.IsZero() {
		w.WriteHeader(http.StatusBadRequest)
		return
	}

	s.reports.mu.Lock()
	defer s.reports.mu.Unlock()
	if s.reports.outage {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	if s.reports.seen == nil {
		s.reports.seen = map[time.Time]bool{}
	}
	sampledAt := body.Payload.SampledAt.UTC()
	if s.reports.seen[sampledAt] {
		_, _ = fmt.Fprint(w, `{"outcome":"duplicate"}`)
		return
	}
	s.reports.seen[sampledAt] = true
	s.reports.metrics = append(s.reports.metrics, sampledAt)
	w.WriteHeader(http.StatusCreated)
	_, _ = fmt.Fprint(w, `{"outcome":"created"}`)
}

func (s *Server) noteConfigRequest(r *http.Request) {
	s.reports.mu.Lock()
	defer s.reports.mu.Unlock()
	s.reports.configs = append(s.reports.configs, r.Header.Get("If-None-Match"))
}
