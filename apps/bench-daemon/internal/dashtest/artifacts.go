package dashtest

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"slices"
	"sync"
)

const maxArtifactBytes = 2 * 1024 * 1024

// ReceivedUpload is content the fake Dash took, with the media type it was sent under.
type ReceivedUpload struct {
	SHA256    string
	MediaType string
	Bytes     int
}

// artifactStore is what the fake Dash holds of the artifact content uploaded to it.
type artifactStore struct {
	mu       sync.Mutex
	held     map[string]bool
	withheld map[string]bool
	uploads  []ReceivedUpload
	heads    []string

	outage        bool
	uploadStatus  int
	uploadIssue   string
	refusedKeys   int
	mailboxMissed int
}

// ArtifactUploads are the contents the upload route took, oldest first. Content
// it already held is not listed again.
func (s *Server) ArtifactUploads() []ReceivedUpload {
	s.artifacts.mu.Lock()
	defer s.artifacts.mu.Unlock()
	return slices.Clone(s.artifacts.uploads)
}

// ArtifactHeads are the hashes asked about with HEAD, oldest first.
func (s *Server) ArtifactHeads() []string {
	s.artifacts.mu.Lock()
	defer s.artifacts.mu.Unlock()
	return slices.Clone(s.artifacts.heads)
}

// ArtifactKeyRefusals is how many artifact requests were refused with 403
// because of the key.
func (s *Server) ArtifactKeyRefusals() int {
	s.artifacts.mu.Lock()
	defer s.artifacts.mu.Unlock()
	return s.artifacts.refusedKeys
}

// MailboxConflicts is how many mailbox requests were answered 409 because an
// artifact named content that was not uploaded.
func (s *Server) MailboxConflicts() int {
	s.artifacts.mu.Lock()
	defer s.artifacts.mu.Unlock()
	return s.artifacts.mailboxMissed
}

// HoldArtifact makes Mission Control hold content with this sha256 already, as
// if an earlier sender had uploaded it.
func (s *Server) HoldArtifact(sha256 string) {
	s.artifacts.mu.Lock()
	defer s.artifacts.mu.Unlock()
	s.artifacts.hold(sha256)
}

// ForgetArtifacts makes Mission Control lose every artifact content it held,
// so an envelope that names one is answered 409 until it is uploaded again.
func (s *Server) ForgetArtifacts() {
	s.artifacts.mu.Lock()
	defer s.artifacts.mu.Unlock()
	s.artifacts.held = nil
}

// WithholdArtifact makes the mailbox route answer 409 for any batch that names
// content with this sha256, even when it was uploaded, as it does for content
// Mission Control lost. The upload and HEAD routes behave as usual.
func (s *Server) WithholdArtifact(sha256 string) {
	s.artifacts.mu.Lock()
	defer s.artifacts.mu.Unlock()
	if s.artifacts.withheld == nil {
		s.artifacts.withheld = map[string]bool{}
	}
	s.artifacts.withheld[sha256] = true
}

// SetArtifactOutage makes the artifact routes answer 503 while on.
func (s *Server) SetArtifactOutage(on bool) {
	s.artifacts.mu.Lock()
	defer s.artifacts.mu.Unlock()
	s.artifacts.outage = on
}

// RefuseArtifactUploads makes the upload route answer status instead of
// taking content. For 422 the body names issue, as Mission Control's does:
// `too-large`, `hash-mismatch` or `unsupported-media-type`. Zero status makes
// it take content again.
func (s *Server) RefuseArtifactUploads(status int, issue string) {
	s.artifacts.mu.Lock()
	defer s.artifacts.mu.Unlock()
	s.artifacts.uploadStatus = status
	s.artifacts.uploadIssue = issue
}

func (a *artifactStore) hold(sha string) {
	if a.held == nil {
		a.held = map[string]bool{}
	}
	a.held[sha] = true
}

// missing lists the hashes among the artifacts of a mailbox batch that were
// not uploaded, and counts the conflict when there are any.
func (a *artifactStore) missing(hashes []string) []string {
	a.mu.Lock()
	defer a.mu.Unlock()
	var missing []string
	for _, sha := range hashes {
		if (!a.held[sha] || a.withheld[sha]) && !slices.Contains(missing, sha) {
			missing = append(missing, sha)
		}
	}
	if len(missing) > 0 {
		a.mailboxMissed++
	}
	return missing
}

// artifactRefused answers a request that must not be served, for the key or an
// outage, and is true when it did. The caller holds the artifacts lock.
func (s *Server) artifactRefused(w http.ResponseWriter, r *http.Request) bool {
	switch {
	case !s.authorized(r):
		s.artifacts.refusedKeys++
		w.WriteHeader(http.StatusForbidden)
	case s.artifacts.outage:
		w.WriteHeader(http.StatusServiceUnavailable)
	default:
		return false
	}
	return true
}

func (s *Server) handleArtifactHead(w http.ResponseWriter, r *http.Request) {
	s.artifacts.mu.Lock()
	defer s.artifacts.mu.Unlock()
	if s.artifactRefused(w, r) {
		return
	}

	sha := r.PathValue("sha256")
	s.artifacts.heads = append(s.artifacts.heads, sha)
	if s.artifacts.held[sha] {
		w.WriteHeader(http.StatusOK)
		return
	}
	w.WriteHeader(http.StatusNotFound)
}

func (s *Server) handleArtifactUpload(w http.ResponseWriter, r *http.Request) {
	s.artifacts.mu.Lock()
	defer s.artifacts.mu.Unlock()
	if s.artifactRefused(w, r) {
		return
	}
	if status := s.artifacts.uploadStatus; status != 0 {
		w.WriteHeader(status)
		if status == http.StatusUnprocessableEntity {
			_, _ = fmt.Fprintf(w, `{"issue":%q,"message":"refused by the fake Dash"}`, s.artifacts.uploadIssue)
		}
		return
	}

	body, err := io.ReadAll(io.LimitReader(r.Body, maxArtifactBytes+1))
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	sha := r.PathValue("sha256")
	digest := sha256.Sum256(body)
	switch {
	case len(body) > maxArtifactBytes:
		refuse(w, "too-large")
		return
	case hex.EncodeToString(digest[:]) != sha:
		refuse(w, "hash-mismatch")
		return
	case r.Header.Get("X-Artifact-Media-Type") == "":
		refuse(w, "unsupported-media-type")
		return
	}

	status := http.StatusOK
	if !s.artifacts.held[sha] {
		status = http.StatusCreated
		s.artifacts.hold(sha)
		s.artifacts.uploads = append(s.artifacts.uploads, ReceivedUpload{SHA256: sha, MediaType: r.Header.Get("X-Artifact-Media-Type"), Bytes: len(body)})
	}
	w.WriteHeader(status)
	_, _ = fmt.Fprintf(w, `{"sha256":%q,"bytes":%d}`, sha, len(body))
}

func refuse(w http.ResponseWriter, issue string) {
	w.WriteHeader(http.StatusUnprocessableEntity)
	_ = json.NewEncoder(w).Encode(map[string]string{"issue": issue, "message": "refused by the fake Dash"})
}
