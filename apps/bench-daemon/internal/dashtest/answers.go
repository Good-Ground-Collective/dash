package dashtest

import (
	"encoding/json"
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
// agent.answer, for the agents. It is handed over, oldest first, until its
// question is acknowledged. A question id is read from payload.questionId.
func (s *Server) QueueAnswer(envelope string) {
	s.answers.mu.Lock()
	defer s.answers.mu.Unlock()
	s.answers.pending = append(s.answers.pending, json.RawMessage(envelope))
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
		Answers []json.RawMessage `json:"answers"`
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
		QuestionIDs []string `json:"questionIds"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || len(body.QuestionIDs) == 0 || len(body.QuestionIDs) > maxAnswers {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	s.answers.acknowledged = append(s.answers.acknowledged, slices.Clone(body.QuestionIDs))
	s.answers.ackFetches = append(s.answers.ackFetches, s.answers.fetches)

	delivered := []string{}
	ignored := []string{}
	for _, id := range body.QuestionIDs {
		before := len(s.answers.pending)
		s.answers.pending = slices.DeleteFunc(s.answers.pending, func(raw json.RawMessage) bool {
			return questionOf(raw) == id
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

func questionOf(raw json.RawMessage) string {
	var envelope struct {
		Payload struct {
			QuestionID string `json:"questionId"`
		} `json:"payload"`
	}
	_ = json.Unmarshal(raw, &envelope)
	return envelope.Payload.QuestionID
}
