package dash

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"
)

// RunCredentials is what Dash hands a bench for one run of an agent's task. Its
// tokens are secrets: they are not to be logged or stored.
type RunCredentials struct {
	// GitHub is nil for an agent with no GitHub identity.
	GitHub *GitHubCredential `json:"github"`

	Claude ClaudeCredential `json:"claude"`

	Name string `json:"name"`

	// Persona is empty while the agent's persona is turned off.
	Persona string `json:"persona"`

	// Plugins are the plugins the agent runs with, as name@marketplace.
	Plugins []string `json:"plugins"`
}

// GitHubCredential is an installation token of the agent's GitHub App.
type GitHubCredential struct {
	Token     string    `json:"token"`
	Slug      string    `json:"slug"`
	ExpiresAt time.Time `json:"expiresAt"`
}

// ClaudeCredential is the Claude token chosen for the run.
type ClaudeCredential struct {
	TokenID string `json:"tokenId"`
	Token   string `json:"token"`
}

// RunCredentials fetches the credentials of the agent task the bench holds under
// claimID. It returns ErrTaskLeaseLost when the claim id is stale or the lease
// has lapsed, and an error when the answer lacks the agent's
// name or a token it should carry.
func (c *Client) RunCredentials(ctx context.Context, benchID, key, taskID, claimID string) (RunCredentials, error) {
	route, err := taskRoute(taskID, "run-credentials")
	if err != nil {
		return RunCredentials{}, fmt.Errorf("fetch the run credentials: %w", err)
	}
	body, err := json.Marshal(struct {
		ClaimID string `json:"claimId"`
	}{ClaimID: claimID})
	if err != nil {
		return RunCredentials{}, fmt.Errorf("encode the run credentials request: %w", err)
	}
	answer, err := c.taskCall(ctx, http.MethodPost, benchID, route, key, body)
	if err != nil {
		return RunCredentials{}, err
	}

	var credentials RunCredentials
	if err := json.Unmarshal(answer, &credentials); err != nil {
		return RunCredentials{}, fmt.Errorf("read the run credentials: %w", err)
	}
	if credentials.Name == "" {
		return RunCredentials{}, errors.New("read the run credentials: there is no agent name")
	}
	if credentials.Claude.TokenID == "" || credentials.Claude.Token == "" {
		return RunCredentials{}, errors.New("read the run credentials: there is no Claude token")
	}
	if github := credentials.GitHub; github != nil && (github.Token == "" || github.Slug == "" || github.ExpiresAt.IsZero()) {
		return RunCredentials{}, errors.New("read the run credentials: the GitHub identity is incomplete")
	}
	return credentials, nil
}
