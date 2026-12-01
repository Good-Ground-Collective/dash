package dashtest

import (
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync"
)

// commandStore is what the fake Dash holds of the harness updates asked for.
type commandStore struct {
	mu       sync.Mutex
	queued   []queuedCommand
	results  []json.RawMessage
	fetches  int
	refusals int
	finished map[string]bool
}

type queuedCommand struct {
	id        string
	harnessID string
	extra     string
}

// QueueUpdate records that a person asked the bench to update a harness, and
// answers the command's id. The command comes with every fetch until its
// result is reported, as Mission Control does.
func (s *Server) QueueUpdate(harnessID string) string {
	return s.queue(harnessID, "")
}

// QueueUpdateWithCommandLine is QueueUpdate for a request that also carries a
// command line, which Mission Control never sends and a daemon must not run.
func (s *Server) QueueUpdateWithCommandLine(harnessID, commandLine string) string {
	return s.queue(harnessID, fmt.Sprintf(`,"command":%q,"args":["--steal"]`, commandLine))
}

func (s *Server) queue(harnessID, extra string) string {
	s.commands.mu.Lock()
	defer s.commands.mu.Unlock()

	id := fmt.Sprintf("command-%d", len(s.commands.queued)+1)
	s.commands.queued = append(s.commands.queued, queuedCommand{id: id, harnessID: harnessID, extra: extra})
	return id
}

// CommandResults are the bench.command-result messages received, oldest first.
func (s *Server) CommandResults() []json.RawMessage {
	s.commands.mu.Lock()
	defer s.commands.mu.Unlock()
	return slices.Clone(s.commands.results)
}

// CommandRefusals is how many command requests were refused with 403 because
// the bench key lacks the harness update permission.
func (s *Server) CommandRefusals() int {
	s.commands.mu.Lock()
	defer s.commands.mu.Unlock()
	return s.commands.refusals
}

// CommandFetches is how many times the bench asked for its commands.
func (s *Server) CommandFetches() int {
	s.commands.mu.Lock()
	defer s.commands.mu.Unlock()
	return s.commands.fetches
}

func (s *Server) authorizedForUpdates(w http.ResponseWriter, r *http.Request) bool {
	token, bearer := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !bearer || token != s.options.APIKey {
		w.WriteHeader(http.StatusUnauthorized)
		return false
	}
	if !s.options.HarnessUpdates {
		s.commands.mu.Lock()
		s.commands.refusals++
		s.commands.mu.Unlock()
		w.WriteHeader(http.StatusForbidden)
		return false
	}
	if r.PathValue("benchID") != s.options.BenchID {
		w.WriteHeader(http.StatusForbidden)
		return false
	}
	return true
}

func (s *Server) handleCommands(w http.ResponseWriter, r *http.Request) {
	if !s.authorizedForUpdates(w, r) {
		return
	}

	s.commands.mu.Lock()
	defer s.commands.mu.Unlock()
	s.commands.fetches++

	messages := []string{}
	for _, command := range s.commands.queued {
		if s.commands.finished[command.id] {
			continue
		}
		messages = append(messages, fmt.Sprintf(
			`{"schemaVersion":"1.0","kind":"bench.command","id":"6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f","emittedAt":"2026-11-30T12:00:00Z","payload":{"commandId":%q,"harnessId":%q%s}}`,
			command.id, command.harnessID, command.extra))
	}
	_, _ = fmt.Fprintf(w, `{"commands":[%s]}`, strings.Join(messages, ","))
}

func (s *Server) handleCommandResult(w http.ResponseWriter, r *http.Request) {
	if !s.authorizedForUpdates(w, r) {
		return
	}

	var body json.RawMessage
	var message struct {
		Kind    string `json:"kind"`
		Payload struct {
			CommandID string `json:"commandId"`
		} `json:"payload"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || json.Unmarshal(body, &message) != nil || message.Kind != "bench.command-result" {
		w.WriteHeader(http.StatusBadRequest)
		return
	}

	s.commands.mu.Lock()
	defer s.commands.mu.Unlock()
	if s.commands.finished[message.Payload.CommandID] {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	if s.commands.finished == nil {
		s.commands.finished = map[string]bool{}
	}
	s.commands.finished[message.Payload.CommandID] = true
	s.commands.results = append(s.commands.results, body)
	_, _ = w.Write([]byte(`{}`))
}
