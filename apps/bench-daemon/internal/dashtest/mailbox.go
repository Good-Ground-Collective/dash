package dashtest

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"sync"
)

const maxMailboxMessages = 100

var contentHash = regexp.MustCompile(`^[0-9a-f]{64}$`)

// mailboxStore is what the fake Dash holds of the mailbox envelopes sent to it.
type mailboxStore struct {
	mu          sync.Mutex
	outage      bool
	batches     []int
	reporters   []string
	deliveries  int
	owners      map[string]string
	refusals    map[string]string
	unexplained map[string]bool
	stored      map[string]bool
	questions   []string
	artifacts   []string
	received    []string
	refusedKeys int
	tooLarge    int
	unarrived   int
	requests    int

	acceptsAnswers bool
}

// MailboxBatches are the sizes of the batches the mailbox route took, oldest first.
func (s *Server) MailboxBatches() []int {
	s.mailbox.mu.Lock()
	defer s.mailbox.mu.Unlock()
	return slices.Clone(s.mailbox.batches)
}

// MailboxRequests counts every request the mailbox route took under an
// accepted key, whatever it answered.
func (s *Server) MailboxRequests() int {
	s.mailbox.mu.Lock()
	defer s.mailbox.mu.Unlock()
	return s.mailbox.requests
}

// MailboxUnarrived counts the batches answered 409 because an envelope names
// an artifact Mission Control has not stored.
func (s *Server) MailboxUnarrived() int {
	s.mailbox.mu.Lock()
	defer s.mailbox.mu.Unlock()
	return s.mailbox.unarrived
}

// MailboxReporters are the reporter names the mailbox batches were sent under, one per batch.
func (s *Server) MailboxReporters() []string {
	s.mailbox.mu.Lock()
	defer s.mailbox.mu.Unlock()
	return slices.Clone(s.mailbox.reporters)
}

// MailboxDeliveries counts every envelope received, including ones Mission
// Control had already stored and answered as duplicates or refused as invalid.
func (s *Server) MailboxDeliveries() int {
	s.mailbox.mu.Lock()
	defer s.mailbox.mu.Unlock()
	return s.mailbox.deliveries
}

// MailboxQuestions are the ids of the envelopes stored so far, in the order
// they were first received.
func (s *Server) MailboxQuestions() []string {
	s.mailbox.mu.Lock()
	defer s.mailbox.mu.Unlock()
	return slices.Clone(s.mailbox.questions)
}

// MailboxEnvelopes are the envelopes received, as they were sent, oldest first.
func (s *Server) MailboxEnvelopes() []string {
	s.mailbox.mu.Lock()
	defer s.mailbox.mu.Unlock()
	return slices.Clone(s.mailbox.received)
}

// MailboxArtifacts are the envelope ids of the agent.artifact messages stored
// so far, in the order they were first received.
func (s *Server) MailboxArtifacts() []string {
	s.mailbox.mu.Lock()
	defer s.mailbox.mu.Unlock()
	return slices.Clone(s.mailbox.artifacts)
}

// MailboxKeyRefusals is how many mailbox requests were refused with 403
// because of the key.
func (s *Server) MailboxKeyRefusals() int {
	s.mailbox.mu.Lock()
	defer s.mailbox.mu.Unlock()
	return s.mailbox.refusedKeys
}

// MailboxTooLarge is how many mailbox requests were refused with 413 for
// being over MailboxBodyLimit.
func (s *Server) MailboxTooLarge() int {
	s.mailbox.mu.Lock()
	defer s.mailbox.mu.Unlock()
	return s.mailbox.tooLarge
}

// SetMailboxOutage makes the mailbox route answer 503 while on, as Mission
// Control does when it is down, and keep nothing.
func (s *Server) SetMailboxOutage(on bool) {
	s.mailbox.mu.Lock()
	defer s.mailbox.mu.Unlock()
	s.mailbox.outage = on
}

// ClaimMailboxID makes key the owner of an envelope id, so another key sending
// it is answered `id-in-use` as Mission Control does.
func (s *Server) ClaimMailboxID(key, id string) {
	s.mailbox.mu.Lock()
	defer s.mailbox.mu.Unlock()
	if s.mailbox.owners == nil {
		s.mailbox.owners = map[string]string{}
	}
	s.mailbox.owners[id] = key
}

// RefuseMailboxID makes the mailbox route answer an envelope with this id
// `invalid` for the reason, with one issue, as Mission Control does for an
// envelope it finds wrong.
func (s *Server) RefuseMailboxID(id, reason string) {
	s.mailbox.mu.Lock()
	defer s.mailbox.mu.Unlock()
	if s.mailbox.refusals == nil {
		s.mailbox.refusals = map[string]string{}
	}
	s.mailbox.refusals[id] = reason
}

// RefuseMailboxIDWithoutIssues is RefuseMailboxID for an envelope Mission
// Control refuses without naming an issue, as it does for `id-in-use`.
func (s *Server) RefuseMailboxIDWithoutIssues(id, reason string) {
	s.RefuseMailboxID(id, reason)
	s.mailbox.mu.Lock()
	defer s.mailbox.mu.Unlock()
	if s.mailbox.unexplained == nil {
		s.mailbox.unexplained = map[string]bool{}
	}
	s.mailbox.unexplained[id] = true
}

// SetMailboxAcceptsAnswers makes the mailbox route store an agent.answer, and
// answer `created` or `duplicate` for it, instead of refusing it as
// `not-yet-supported`, which is what Mission Control does today.
func (s *Server) SetMailboxAcceptsAnswers(on bool) {
	s.mailbox.mu.Lock()
	defer s.mailbox.mu.Unlock()
	s.mailbox.acceptsAnswers = on
}

func (s *Server) handleMailbox(w http.ResponseWriter, r *http.Request) {
	key, bearer := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !bearer || (key != s.options.APIKey && !slices.Contains(s.options.OtherAPIKeys, key)) {
		s.mailbox.mu.Lock()
		s.mailbox.refusedKeys++
		s.mailbox.mu.Unlock()
		w.WriteHeader(http.StatusForbidden)
		return
	}

	s.mailbox.mu.Lock()
	defer s.mailbox.mu.Unlock()
	s.mailbox.requests++
	if s.mailbox.outage {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}

	raw, err := io.ReadAll(r.Body)
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	if limit := s.options.MailboxBodyLimit; limit > 0 && len(raw) > limit {
		s.mailbox.tooLarge++
		w.WriteHeader(http.StatusRequestEntityTooLarge)
		return
	}

	var body struct {
		Messages []json.RawMessage `json:"messages"`
	}
	if err := json.Unmarshal(raw, &body); err != nil || len(body.Messages) == 0 || len(body.Messages) > maxMailboxMessages {
		w.WriteHeader(http.StatusBadRequest)
		return
	}

	if missing := s.artifacts.missing(namedContent(body.Messages)); len(missing) > 0 {
		w.WriteHeader(http.StatusConflict)
		_ = json.NewEncoder(w).Encode(map[string]any{
			"statusCode": http.StatusConflict, "code": "ARTIFACT_CONTENT_MISSING", "error": "Conflict",
			"message": "Content the batch names has not been uploaded.", "hashes": missing, "artifactIds": []string{},
		})
		return
	}

	if gone := s.mailbox.unstoredArtifacts(body.Messages); len(gone) > 0 {
		s.mailbox.unarrived++
		w.WriteHeader(http.StatusConflict)
		_ = json.NewEncoder(w).Encode(map[string]any{
			"statusCode": http.StatusConflict, "code": "ARTIFACT_CONTENT_MISSING", "error": "Conflict",
			"message": "An artifact the batch names has not arrived.", "hashes": []string{}, "artifactIds": gone,
		})
		return
	}

	s.mailbox.batches = append(s.mailbox.batches, len(body.Messages))
	s.mailbox.reporters = append(s.mailbox.reporters, r.PathValue("reporterName"))
	if s.mailbox.owners == nil {
		s.mailbox.owners = map[string]string{}
	}

	results := make([]string, 0, len(body.Messages))
	for _, message := range body.Messages {
		s.mailbox.deliveries++
		s.mailbox.received = append(s.mailbox.received, string(message))
		results = append(results, s.mailbox.judge(key, message))
	}
	_, _ = fmt.Fprintf(w, `{"results":[%s]}`, strings.Join(results, ","))
}

// unstoredArtifacts lists the artifact ids the agent.question envelopes among
// messages name that Dash has not stored and no agent.artifact in the same
// batch supplies, as Mission Control answers 409 for them.
func (m *mailboxStore) unstoredArtifacts(messages []json.RawMessage) []string {
	supplied := map[string]bool{}
	var named []string
	for _, message := range messages {
		var envelope struct {
			Kind    string `json:"kind"`
			Payload struct {
				ArtifactID string `json:"artifactId"`
				Artifacts  []struct {
					ArtifactID string `json:"artifactId"`
				} `json:"artifacts"`
			} `json:"payload"`
		}
		if err := json.Unmarshal(message, &envelope); err != nil {
			continue
		}
		switch envelope.Kind {
		case "agent.artifact":
			supplied[envelope.Payload.ArtifactID] = true
		case "agent.question":
			for _, artifact := range envelope.Payload.Artifacts {
				named = append(named, artifact.ArtifactID)
			}
		}
	}

	var gone []string
	for _, id := range named {
		if !m.stored[id] && !supplied[id] && !slices.Contains(gone, id) {
			gone = append(gone, id)
		}
	}
	return gone
}

// namedContent lists the valid content hashes the agent.artifact envelopes
// among messages name. An invalid hash is judged per envelope, not a conflict.
func namedContent(messages []json.RawMessage) []string {
	var hashes []string
	for _, message := range messages {
		var envelope struct {
			Kind    string `json:"kind"`
			Payload struct {
				Variants []struct {
					Content struct {
						Sha256 string `json:"sha256"`
					} `json:"content"`
				} `json:"variants"`
			} `json:"payload"`
		}
		if err := json.Unmarshal(message, &envelope); err != nil || envelope.Kind != "agent.artifact" {
			continue
		}
		for _, variant := range envelope.Payload.Variants {
			if contentHash.MatchString(variant.Content.Sha256) {
				hashes = append(hashes, variant.Content.Sha256)
			}
		}
	}
	return hashes
}

// judge answers for one envelope the way Mission Control sorts them: by kind,
// then by whether this key or another already stored the id.
func (m *mailboxStore) judge(key string, message json.RawMessage) string {
	var envelope struct {
		Kind string `json:"kind"`
		ID   string `json:"id"`
	}
	if invalidContentHash(message) {
		return `{"outcome":"invalid","reason":"malformed","issues":[{"path":"payload.variants.content.sha256","message":"must match ^[0-9a-f]{64}$"}]}`
	}
	if err := json.Unmarshal(message, &envelope); err != nil || envelope.Kind == "" {
		return `{"outcome":"invalid","reason":"malformed","issues":[{"path":"kind","message":"An envelope needs a ` + "`kind`" + `."}]}`
	}
	switch envelope.Kind {
	case "agent.answer":
		if m.acceptsAnswers {
			return `{"outcome":"created"}`
		}
		return `{"outcome":"invalid","reason":"not-yet-supported","issues":[]}`
	case "agent.question", "agent.artifact", "agent.report", "mission.decision", "mission.problem", "mission.observation", "mission.handoff":
	default:
		return `{"outcome":"invalid","reason":"unknown-kind","issues":[]}`
	}
	if envelope.ID == "" {
		return `{"outcome":"invalid","reason":"malformed","issues":[{"path":"id","message":"required"}]}`
	}

	if reason, refused := m.refusals[envelope.ID]; refused {
		if m.unexplained[envelope.ID] {
			return fmt.Sprintf(`{"outcome":"invalid","reason":%q,"issues":[]}`, reason)
		}
		return fmt.Sprintf(`{"outcome":"invalid","reason":%q,"issues":[{"path":"payload","message":"refused by the test"}]}`, reason)
	}

	owner, taken := m.owners[envelope.ID]
	if taken && owner != key {
		return `{"outcome":"invalid","reason":"id-in-use","issues":[]}`
	}
	if taken {
		return fmt.Sprintf(`{"outcome":"duplicate","questionId":%q}`, envelope.ID)
	}
	m.owners[envelope.ID] = key
	if envelope.Kind == "agent.artifact" {
		m.storeArtifact(message)
		m.artifacts = append(m.artifacts, envelope.ID)
		return fmt.Sprintf(`{"outcome":"created","artifactId":%q}`, envelope.ID)
	}
	if envelope.Kind == "agent.report" {
		return `{"outcome":"created"}`
	}
	if strings.HasPrefix(envelope.Kind, "mission.") {
		return `{"outcome":"created"}`
	}
	m.questions = append(m.questions, envelope.ID)
	return fmt.Sprintf(`{"outcome":"created","questionId":%q}`, envelope.ID)
}

// invalidContentHash is true for an agent.artifact that names a content hash
// that is not 64 lowercase hex characters.
func invalidContentHash(message json.RawMessage) bool {
	var envelope struct {
		Kind    string `json:"kind"`
		Payload struct {
			Variants []struct {
				Content struct {
					Sha256 string `json:"sha256"`
				} `json:"content"`
			} `json:"variants"`
		} `json:"payload"`
	}
	if err := json.Unmarshal(message, &envelope); err != nil || envelope.Kind != "agent.artifact" {
		return false
	}
	for _, variant := range envelope.Payload.Variants {
		if !contentHash.MatchString(variant.Content.Sha256) {
			return true
		}
	}
	return false
}

// storeArtifact remembers the artifact id an agent.artifact carries, which is
// not the envelope's own id.
func (m *mailboxStore) storeArtifact(message json.RawMessage) {
	var envelope struct {
		Payload struct {
			ArtifactID string `json:"artifactId"`
		} `json:"payload"`
	}
	if err := json.Unmarshal(message, &envelope); err != nil {
		return
	}
	if m.stored == nil {
		m.stored = map[string]bool{}
	}
	m.stored[envelope.Payload.ArtifactID] = true
}
