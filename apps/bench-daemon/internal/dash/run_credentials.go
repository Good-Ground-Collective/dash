package dash

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"
)

// The values of RunCredentials.Work and of the work a claimed task names.
const (
	// WorkAgent is a run of a task that runs as an agent.
	WorkAgent = "agent"
	// WorkPersonal is a run of a task with no agent, as the person who
	// started it.
	WorkPersonal = "personal"
)

// RunCredentials is what Dash hands a bench for one run of a task. Its tokens
// are secrets: they are not to be logged or stored.
type RunCredentials struct {
	// Work is WorkAgent or WorkPersonal. An older Mission Control, which serves
	// agent tasks only, leaves it empty.
	Work string `json:"work"`

	// Restricted is true when the person who started the task did not pair the
	// bench.
	Restricted bool `json:"restricted"`

	// GitHub is nil for an agent with no GitHub identity, and for a personal
	// run that goes on without GitHub.
	GitHub *GitHubCredential `json:"github"`

	// Jira is nil for a run whose objective is not on Jira, and from a Mission
	// Control that predates it.
	Jira *JiraCredential `json:"jira,omitempty"`

	Claude ClaudeCredential `json:"claude"`

	// Name is the agent's name, empty for a personal run.
	Name string `json:"name"`

	// Persona is empty while the agent's persona is turned off.
	Persona string `json:"persona"`

	// Plugins are the plugins the agent runs with, as name@marketplace.
	Plugins []string `json:"plugins"`
}

// GitHubCredential is an installation token of the agent's GitHub App, or for
// a personal run a user token of the person who started the task.
type GitHubCredential struct {
	Token string `json:"token"`
	// Slug names the agent's GitHub App, empty for a personal run.
	Slug string `json:"slug"`
	// Login is the account a personal run's token acts as, empty for an
	// agent's.
	Login     string    `json:"login"`
	ExpiresAt time.Time `json:"expiresAt"`
}

// ClaudeCredential is the Claude token chosen for the run.
type ClaudeCredential struct {
	TokenID string `json:"tokenId"`
	Token   string `json:"token"`
}

// RunCredentials fetches the credentials of the task the bench holds under
// claimID. It returns ErrTaskLeaseLost when the claim id is stale or the lease
// has lapsed, ErrCredentialsRevoked when the run's credentials were revoked,
// and an error when the answer is of an unknown work or lacks what
// a run of its work needs.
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

	credentials, err := decodeRunCredentials(answer)
	if err != nil {
		return RunCredentials{}, fmt.Errorf("read the run credentials: %w", err)
	}
	return credentials, nil
}

// decodeRunCredentials reads an answer and checks it is complete for its work.
// A personal answer must say whether it is restricted, since reading a missing
// flag as false would run it unrestricted.
func decodeRunCredentials(answer []byte) (RunCredentials, error) {
	var decoded struct {
		RunCredentials
		Restricted *bool `json:"restricted"`
	}
	if err := json.Unmarshal(answer, &decoded); err != nil {
		return RunCredentials{}, err
	}
	credentials := decoded.RunCredentials
	if decoded.Restricted != nil {
		credentials.Restricted = *decoded.Restricted
	}

	switch credentials.Work {
	case "", WorkAgent:
		if err := credentials.checkAgent(); err != nil {
			return RunCredentials{}, err
		}
	case WorkPersonal:
		if decoded.Restricted == nil {
			return RunCredentials{}, errors.New("there is no restricted flag")
		}
		if err := credentials.checkPersonal(); err != nil {
			return RunCredentials{}, err
		}
	default:
		return RunCredentials{}, fmt.Errorf("unknown work %q", credentials.Work)
	}
	return credentials, nil
}

func (r RunCredentials) checkAgent() error {
	if r.Name == "" {
		return errors.New("there is no agent name")
	}
	if err := r.Claude.check(); err != nil {
		return err
	}
	if github := r.GitHub; github != nil && (github.Token == "" || github.Slug == "" || github.ExpiresAt.IsZero()) {
		return errors.New("the GitHub identity is incomplete")
	}
	return nil
}

func (r RunCredentials) checkPersonal() error {
	if err := r.Claude.check(); err != nil {
		return err
	}
	if github := r.GitHub; github != nil && (github.Token == "" || github.Login == "" || github.ExpiresAt.IsZero()) {
		return errors.New("the GitHub account is incomplete")
	}
	return nil
}

func (c ClaudeCredential) check() error {
	if c.TokenID == "" || c.Token == "" {
		return errors.New("there is no Claude token")
	}
	return nil
}
