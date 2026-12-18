package dashtest

import (
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
)

// memoryStore is what the fake Dash holds of the mission memory it serves.
type memoryStore struct {
	mu       sync.Mutex
	memories map[string]string
	requests []url.Values
}

// SetMissionMemory makes the memory route answer the scope with body, which
// must be JSON, and an ETag drawn from it. The scope is the repository, kind
// and id as the daemon sends them in the query.
func (s *Server) SetMissionMemory(repository, kind, id, body string) {
	s.memory.mu.Lock()
	defer s.memory.mu.Unlock()
	if s.memory.memories == nil {
		s.memory.memories = map[string]string{}
	}
	s.memory.memories[memoryScope(repository, kind, id)] = body
}

// MissionMemoryRequests are the queries the memory route received, oldest first.
func (s *Server) MissionMemoryRequests() []url.Values {
	s.memory.mu.Lock()
	defer s.memory.mu.Unlock()
	return slices.Clone(s.memory.requests)
}

func memoryScope(repository, kind, id string) string {
	return repository + "\n" + kind + "\n" + id
}

func (s *Server) handleMissionMemory(w http.ResponseWriter, r *http.Request) {
	s.memory.mu.Lock()
	defer s.memory.mu.Unlock()

	key, bearer := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !bearer || (key != s.options.APIKey && !slices.Contains(s.options.OtherAPIKeys, key)) {
		w.WriteHeader(http.StatusForbidden)
		return
	}

	query := r.URL.Query()
	s.memory.requests = append(s.memory.requests, query)
	body, ok := s.memory.memories[memoryScope(query.Get("repository"), query.Get("kind"), query.Get("id"))]
	if !ok {
		w.WriteHeader(http.StatusBadRequest)
		return
	}

	digest := sha256.Sum256([]byte(body))
	etag := `"` + hex.EncodeToString(digest[:8]) + `"`
	w.Header().Set("ETag", etag)
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write([]byte(body))
}
