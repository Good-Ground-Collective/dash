package tasks

import (
	"context"
	"fmt"
	"slices"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	heartbeatsPlugin = "dash-heartbeats@dash"

	// maxAgentPlugins is the most plugin ids a runner takes in one list of the
	// start line.
	maxAgentPlugins = 50
)

// PluginLister answers which plugins the bench's Claude Code has turned on for
// work in a folder. harness.PluginLister is one.
type PluginLister interface {
	Enabled(ctx context.Context, claudePath, dir string, toolDirs []string) ([]string, error)
}

// agentRun is what one runner life of an agent's task works with: the agent as
// the start line names it, and the credentials its environment carries.
type agentRun struct {
	start       startAgent
	credentials dash.RunCredentials
	// tokenPath is the file that holds the GitHub token, for an agent with a
	// GitHub identity.
	tokenPath string
}

// secrets are the values that must not show in anything the bench reports.
func (a *agentRun) secrets() []string {
	if a == nil {
		return nil
	}
	values := []string{a.credentials.Claude.Token}
	if a.credentials.GitHub != nil {
		values = append(values, a.credentials.GitHub.Token)
	}
	return values
}

// environment are the variables that give the runner the agent's identity.
func (a *agentRun) environment() []string {
	if a == nil {
		return nil
	}
	env := []string{
		"CLAUDE_CODE_OAUTH_TOKEN=" + a.credentials.Claude.Token,
		"OTEL_RESOURCE_ATTRIBUTES=dash.claude_token_id=" + a.credentials.Claude.TokenID,
	}
	if github := a.credentials.GitHub; github != nil {
		env = append(env,
			"FLIGHT_RULES_GITHUB_APP_TOKEN_FILE="+a.tokenPath,
			"FLIGHT_RULES_GITHUB_APP_SLUG="+github.Slug,
			"GH_TOKEN="+github.Token,
		)
	}
	return env
}

// fetchCredentials asks Dash for the credentials of this claim's run. They are
// fetched before every runner starts, including each time a chat is resumed.
func (s *Supervisor) fetchCredentials(ctx context.Context, task standards.TaskAssignedV1Payload) (dash.RunCredentials, error) {
	call, cancel := context.WithTimeout(ctx, callTimeout)
	defer cancel()

	credentials, err := s.Link.RunCredentials(call, task.TaskID, task.ClaimID)
	if err != nil {
		return dash.RunCredentials{}, fmt.Errorf("fetch the agent's credentials: %w", err)
	}
	return credentials, nil
}

// describeAgent is the start line's account of the agent. The run turns on the
// agent's plugins and turns off every other plugin the bench has on in dir, save
// the one Dash follows the run by.
func (s *Supervisor) describeAgent(ctx context.Context, agentID string, credentials dash.RunCredentials, environment Environment, dir string) (startAgent, error) {
	enabled, err := s.Plugins.Enabled(ctx, environment.ClaudePath, dir, environment.ToolDirs)
	if err != nil {
		return startAgent{}, fmt.Errorf("find the plugins to turn off for the agent: %w", err)
	}

	disabled := slices.DeleteFunc(enabled, func(id string) bool {
		return id == heartbeatsPlugin || slices.Contains(credentials.Plugins, id)
	})
	if len(disabled) > maxAgentPlugins {
		return startAgent{}, fmt.Errorf("this bench has %d plugins to turn off for the agent, and a run can turn off %d", len(disabled), maxAgentPlugins)
	}

	return startAgent{
		ID:             agentID,
		Name:           credentials.Name,
		Persona:        credentials.Persona,
		EnablePlugins:  append([]string{}, credentials.Plugins...),
		DisablePlugins: append([]string{}, disabled...),
	}, nil
}
