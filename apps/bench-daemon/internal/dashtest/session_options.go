package dashtest

import (
	"encoding/json"
	"net/http"
	"slices"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

// maxModelID is the longest model in use Mission Control takes.
const maxModelID = 256

// ChatSessionOptions are the reports of the chat's session options the fake
// accepted, oldest first. The last is what Dash holds.
func (s *Server) ChatSessionOptions(taskID string) []dash.SessionOptions {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()
	if task := s.tasks.find(taskID); task != nil {
		return slices.Clone(task.chat.options)
	}
	return nil
}

// LackSessionOptions makes the fake have no route for session options while on,
// as a Dash that predates it does.
func (s *Server) LackSessionOptions(on bool) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()
	s.tasks.noSessionOptions = on
}

func (s *Server) handleChatSessionOptions(w http.ResponseWriter, r *http.Request) {
	if !s.authorizedForTasks(w, r) {
		return
	}

	var body struct {
		ClaimID string `json:"claimId"`
		Models  []struct {
			dash.SessionModel
			ResolvedModel json.RawMessage `json:"resolvedModel"`
		} `json:"models"`
		Commands     []dash.SessionCommand `json:"commands"`
		CurrentModel json.RawMessage       `json:"currentModel"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Models == nil || body.Commands == nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}

	options := dash.SessionOptions{Models: []dash.SessionModel{}, Commands: body.Commands}
	if err := json.Unmarshal(body.CurrentModel, &options.CurrentModel); err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	if current := options.CurrentModel; current != nil && (*current == "" || len([]rune(*current)) > maxModelID) {
		w.WriteHeader(http.StatusBadRequest)
		return
	}

	for _, model := range body.Models {
		kept := model.SessionModel
		if model.ResolvedModel != nil {
			var resolved *string
			if err := json.Unmarshal(model.ResolvedModel, &resolved); err != nil || resolved == nil || *resolved == "" {
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			kept.ResolvedModel = *resolved
		}
		if kept.ID == "" || kept.EffortLevels == nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		options.Models = append(options.Models, kept)
	}
	if slices.ContainsFunc(body.Commands, func(command dash.SessionCommand) bool {
		return command.Name == "" || command.Aliases == nil || slices.Contains(command.Aliases, "")
	}) {
		w.WriteHeader(http.StatusBadRequest)
		return
	}

	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	if s.tasks.noSessionOptions {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	task := s.heldChat(w, r.PathValue("taskID"), body.ClaimID)
	if task == nil {
		return
	}
	task.chat.options = append(task.chat.options, options)
	w.WriteHeader(http.StatusNoContent)
}
