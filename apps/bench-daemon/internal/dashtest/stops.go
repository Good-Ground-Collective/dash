package dashtest

import (
	"encoding/json"
	"net/http"
	"slices"
	"sync"
)

const maxStops = 100

// stopStore is what the fake Dash holds of the stop requests waiting for the
// agents.
type stopStore struct {
	mu sync.Mutex

	// refusal, when not zero, is the status both stop routes answer with,
	// ahead of any other check.
	refusal int

	pending      []json.RawMessage
	fetches      int
	acknowledged [][]string
}

// QueueStop makes Mission Control hold a stop request, the JSON of an
// agent.stop, for the agents. It is handed over, oldest first, until it is
// acknowledged. Its id is read from the envelope's id.
func (s *Server) QueueStop(envelope string) {
	s.stops.mu.Lock()
	defer s.stops.mu.Unlock()
	s.stops.pending = append(s.stops.pending, json.RawMessage(envelope))
}

// RefuseStopRoutes makes the stops and stop acknowledgement routes answer with
// status, such as 403 for a refused key or 503 for an outage. Zero makes them
// answer normally again.
func (s *Server) RefuseStopRoutes(status int) {
	s.stops.mu.Lock()
	defer s.stops.mu.Unlock()
	s.stops.refusal = status
}

// StopFetches is how many times the stops route was asked.
func (s *Server) StopFetches() int {
	s.stops.mu.Lock()
	defer s.stops.mu.Unlock()
	return s.stops.fetches
}

// AcknowledgedStops are the envelope ids of each stop acknowledgement taken,
// oldest first.
func (s *Server) AcknowledgedStops() [][]string {
	s.stops.mu.Lock()
	defer s.stops.mu.Unlock()
	return slices.Clone(s.stops.acknowledged)
}

func (s *Server) handleStops(w http.ResponseWriter, r *http.Request) {
	s.stops.mu.Lock()
	defer s.stops.mu.Unlock()
	s.stops.fetches++
	if s.refusedStops(w, r) {
		return
	}

	pending := s.stops.pending
	if len(pending) > maxStops {
		pending = pending[:maxStops]
	}
	body, err := json.Marshal(struct {
		Stops []json.RawMessage `json:"stops"`
	}{append([]json.RawMessage{}, pending...)})
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	_, _ = w.Write(body)
}

func (s *Server) handleStopAck(w http.ResponseWriter, r *http.Request) {
	s.stops.mu.Lock()
	defer s.stops.mu.Unlock()
	if s.refusedStops(w, r) {
		return
	}

	var body struct {
		StopIDs []string `json:"stopIds"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || len(body.StopIDs) == 0 || len(body.StopIDs) > maxStops {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	s.stops.acknowledged = append(s.stops.acknowledged, slices.Clone(body.StopIDs))

	delivered := []string{}
	ignored := []string{}
	for _, id := range body.StopIDs {
		before := len(s.stops.pending)
		s.stops.pending = slices.DeleteFunc(s.stops.pending, func(raw json.RawMessage) bool {
			return stopIDOf(raw) == id
		})
		if len(s.stops.pending) < before {
			delivered = append(delivered, id)
		} else {
			ignored = append(ignored, id)
		}
	}
	_ = json.NewEncoder(w).Encode(map[string][]string{"delivered": delivered, "ignoredIds": ignored})
}

// refusedStops answers a request that must not be served, and is true when it
// did. The caller holds the stops lock.
func (s *Server) refusedStops(w http.ResponseWriter, r *http.Request) bool {
	switch {
	case s.stops.refusal != 0:
		w.WriteHeader(s.stops.refusal)
	case !s.authorized(r):
		w.WriteHeader(http.StatusForbidden)
	default:
		return false
	}
	return true
}

func stopIDOf(raw json.RawMessage) string {
	var envelope struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(raw, &envelope)
	return envelope.ID
}
