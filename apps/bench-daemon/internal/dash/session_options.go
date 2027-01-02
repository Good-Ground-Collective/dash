package dash

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
)

// SessionModel is one model a chat's session can run on.
type SessionModel struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// ResolvedModel is the full id of the model ID runs, empty when unknown.
	ResolvedModel string   `json:"resolvedModel,omitempty"`
	EffortLevels  []string `json:"effortLevels"`
}

// SessionCommand is one slash command a message of a chat can start with.
type SessionCommand struct {
	Name         string   `json:"name"`
	Description  string   `json:"description"`
	ArgumentHint string   `json:"argumentHint"`
	Aliases      []string `json:"aliases"`
}

// SessionOptions is what a chat's running session offers and the model it is
// using, nil when that is not known. Dash takes no null list, so no slice in it
// may be nil, those of the models and commands included.
type SessionOptions struct {
	Models       []SessionModel   `json:"models"`
	Commands     []SessionCommand `json:"commands"`
	CurrentModel *string          `json:"currentModel"`
}

// ReportSessionOptions tells Dash what a chat's session offers, replacing what
// it was told before. It returns ErrTaskLeaseLost when the claim is not the
// bench's.
func (c *Client) ReportSessionOptions(ctx context.Context, benchID, key, taskID, claimID string, options SessionOptions) error {
	route, err := taskRoute(taskID, "session-options")
	if err != nil {
		return fmt.Errorf("report the chat's session options: %w", err)
	}

	var body bytes.Buffer
	encoder := json.NewEncoder(&body)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(struct {
		ClaimID string `json:"claimId"`
		SessionOptions
	}{ClaimID: claimID, SessionOptions: options}); err != nil {
		return fmt.Errorf("encode the chat's session options: %w", err)
	}

	_, err = c.taskCall(ctx, http.MethodPut, benchID, route, key, body.Bytes())
	return err
}
