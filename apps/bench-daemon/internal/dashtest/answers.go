package dashtest

import (
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
)

const maxAnswers = 100

// answerStore is what the fake Dash holds of the answers waiting for the
// agents and of the owner's "I'm away" flag.
type answerStore struct {
	mu sync.Mutex

	// refusal, when not zero, is the status every answer and presence route
	// answers with, ahead of any other check.
	refusal int

	// ackRefusal, when not zero, is the status the acknowledgement route alone
	// answers with.
	ackRefusal int

	pending      []json.RawMessage
	fetches      int
	acknowledged [][]string
	ackAttempts  int
	// ackFetches is how many fetches had been asked when each acknowledgement
	// was taken.
	ackFetches []int

	away       bool
	updatedAt  *string
	version    int
	presenceIf []string
	// presenceRefused is how many presence requests were refused.
	presenceRefused int
}

// QueueAnswer makes Mission Control hold an answer, the JSON of an
// agent.answer, for the agents. It is handed over in the inbox, oldest first,
// until its question is acknowledged. The question id and the session are read
// from payload.questionId and payload.sessionId, and the file is named
// <questionId>.answer.json.
func (s *Server) QueueAnswer(envelope string) {
	var named struct {
		Payload struct {
			QuestionID string `json:"questionId"`
			SessionID  string `json:"sessionId"`
		} `json:"payload"`
	}
	_ = json.Unmarshal([]byte(envelope), &named)
	s.QueueInboxItem(named.Payload.SessionID, named.Payload.QuestionID+".answer.json", envelope)
}

// QueueInboxItem makes Mission Control hold an inbox item for the agents: the
// JSON of an agent.answer, artifact.status or artifact.comment to be written
// as fileName in the inbox of sessionID. It is handed over, oldest first, until
// acknowledged by its ack id: an answer's payload.questionId, otherwise the
// envelope's id.
func (s *Server) QueueInboxItem(sessionID, fileName, envelope string) {
	item, err := json.Marshal(struct {
		SessionID string          `json:"sessionId"`
		FileName  string          `json:"fileName"`
		Envelope  json.RawMessage `json:"envelope"`
	}{sessionID, fileName, json.RawMessage(envelope)})
	if err != nil {
		panic(fmt.Sprintf("dashtest: queue inbox item: %v", err))
	}
	s.answers.mu.Lock()
	defer s.answers.mu.Unlock()
	s.answers.pending = append(s.answers.pending, item)
}

// RefuseAnswerRoutes makes the answers, acknowledgement and presence routes
// answer with status, such as 403 for a refused key or 503 for an outage.
// Zero makes them answer normally again.
func (s *Server) RefuseAnswerRoutes(status int) {
	s.answers.mu.Lock()
	defer s.answers.mu.Unlock()
	s.answers.refusal = status
}

// RefuseAcknowledgements makes the acknowledgement route alone answer with
// status, such as 503. Zero makes it answer normally again.
func (s *Server) RefuseAcknowledgements(status int) {
	s.answers.mu.Lock()
	defer s.answers.mu.Unlock()
	s.answers.ackRefusal = status
}

// AcknowledgementAttempts is how many times the acknowledgement route was
// asked, taken or not.
func (s *Server) AcknowledgementAttempts() int {
	s.answers.mu.Lock()
	defer s.answers.mu.Unlock()
	return s.answers.ackAttempts
}

// FetchesAtEachAcknowledgement is how many times the answers route had been
// asked when each acknowledgement was taken, oldest first.
func (s *Server) FetchesAtEachAcknowledgement() []int {
	s.answers.mu.Lock()
	defer s.answers.mu.Unlock()
	return slices.Clone(s.answers.ackFetches)
}

// AnswerFetches is how many times the answers route was asked.
func (s *Server) AnswerFetches() int {
	s.answers.mu.Lock()
	defer s.answers.mu.Unlock()
	return s.answers.fetches
}

// AcknowledgedAnswers are the question ids of each acknowledgement taken,
// oldest first.
func (s *Server) AcknowledgedAnswers() [][]string {
	s.answers.mu.Lock()
	defer s.answers.mu.Unlock()
	return slices.Clone(s.answers.acknowledged)
}

// SetPresence sets whether the owner is away and when they last changed it,
// nil for never. Each call gives the reading a new ETag.
func (s *Server) SetPresence(away bool, updatedAt *string) {
	s.answers.mu.Lock()
	defer s.answers.mu.Unlock()
	s.answers.away = away
	s.answers.updatedAt = updatedAt
	s.answers.version++
}

// PresenceRequests are the If-None-Match values the presence route was asked
// with, one per request that got an answer, empty for none.
func (s *Server) PresenceRequests() []string {
	s.answers.mu.Lock()
	defer s.answers.mu.Unlock()
	return slices.Clone(s.answers.presenceIf)
}

// PresenceRefusals is how many presence requests were refused, by
// RefuseAnswerRoutes or for the key.
func (s *Server) PresenceRefusals() int {
	s.answers.mu.Lock()
	defer s.answers.mu.Unlock()
	return s.answers.presenceRefused
}

// authorized is true when the request carries the bench key or one of the others.
func (s *Server) authorized(r *http.Request) bool {
	key, bearer := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	return bearer && (key == s.options.APIKey || slices.Contains(s.options.OtherAPIKeys, key))
}

func (s *Server) handleAnswers(w http.ResponseWriter, r *http.Request) {
	s.answers.mu.Lock()
	defer s.answers.mu.Unlock()
	s.answers.fetches++
	if s.refused(w, r) {
		return
	}

	pending := s.answers.pending
	if len(pending) > maxAnswers {
		pending = pending[:maxAnswers]
	}
	body, err := json.Marshal(struct {
		Items []json.RawMessage `json:"items"`
	}{append([]json.RawMessage{}, pending...)})
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	_, _ = w.Write(body)
}

func (s *Server) handleAnswerAck(w http.ResponseWriter, r *http.Request) {
	s.answers.mu.Lock()
	defer s.answers.mu.Unlock()
	s.answers.ackAttempts++
	if s.answers.ackRefusal != 0 {
		w.WriteHeader(s.answers.ackRefusal)
		return
	}
	if s.refused(w, r) {
		return
	}

	var body struct {
		IDs []string `json:"ids"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || len(body.IDs) == 0 || len(body.IDs) > maxAnswers {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	s.answers.acknowledged = append(s.answers.acknowledged, slices.Clone(body.IDs))
	s.answers.ackFetches = append(s.answers.ackFetches, s.answers.fetches)

	delivered := []string{}
	ignored := []string{}
	for _, id := range body.IDs {
		before := len(s.answers.pending)
		s.answers.pending = slices.DeleteFunc(s.answers.pending, func(raw json.RawMessage) bool {
			return ackIDOf(raw) == id
		})
		if len(s.answers.pending) < before {
			delivered = append(delivered, id)
		} else {
			ignored = append(ignored, id)
		}
	}
	_ = json.NewEncoder(w).Encode(map[string][]string{"delivered": delivered, "ignoredIds": ignored})
}

func (s *Server) handlePresence(w http.ResponseWriter, r *http.Request) {
	s.answers.mu.Lock()
	defer s.answers.mu.Unlock()
	if s.refused(w, r) {
		s.answers.presenceRefused++
		return
	}

	s.answers.presenceIf = append(s.answers.presenceIf, r.Header.Get("If-None-Match"))
	etag := `"presence-` + strconv.Itoa(s.answers.version) + `"`
	w.Header().Set("ETag", etag)
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(http.StatusNotModified)
		return
	}

	body, err := json.Marshal(struct {
		Away      bool    `json:"away"`
		UpdatedAt *string `json:"updatedAt"`
	}{s.answers.away, s.answers.updatedAt})
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	_, _ = w.Write(body)
}

// refused answers a request that must not be served, and is true when it did,
// so the caller serves nothing more. The caller holds the answers lock.
func (s *Server) refused(w http.ResponseWriter, r *http.Request) bool {
	switch {
	case s.answers.refusal != 0:
		w.WriteHeader(s.answers.refusal)
	case !s.authorized(r):
		w.WriteHeader(http.StatusForbidden)
	default:
		return false
	}
	return true
}

func ackIDOf(item json.RawMessage) string {
	var held struct {
		Envelope struct {
			Kind    string `json:"kind"`
			ID      string `json:"id"`
			Payload struct {
				QuestionID string `json:"questionId"`
			} `json:"payload"`
		} `json:"envelope"`
	}
	_ = json.Unmarshal(item, &held)
	if held.Envelope.Kind == "agent.answer" {
		return held.Envelope.Payload.QuestionID
	}
	return held.Envelope.ID
}
