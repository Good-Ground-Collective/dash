package tasks

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"slices"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backoff"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	// maxAgentPlugins is the most plugin ids a runner takes in one list of the
	// start line.
	maxAgentPlugins = 50

	// credentialAttempts is how often a run's first credentials are asked for
	// while Dash is out of reach.
	credentialAttempts = 5

	// withoutGitHubToken is the GH_TOKEN of a run with no GitHub. GitHub refuses
	// it, and with a GH_TOKEN set gh never looks for a token the bench's own gh
	// saved in the system keychain.
	withoutGitHubToken = "no-github-access"

	// gitHubCredentialHelper is the git credential helper of a run with GitHub.
	// It reads the run's token file each time git asks, so a refreshed token is
	// used at once, and answers nothing when the file is gone. git's store and
	// erase are ignored, so the token is kept nowhere else.
	gitHubCredentialHelper = `!f() { test "$1" = get || return 0; ` +
		`token=$(cat "$FLIGHT_RULES_GITHUB_APP_TOKEN_FILE" 2>/dev/null); ` +
		`test -n "$token" || return 0; ` +
		`printf 'username=x-access-token\npassword=%s\n' "$token"; }; f`
)

var (
	errUnknownWork = errors.New("the task does not say whose credentials it runs with")
	errOtherWork   = errors.New("the credentials answered are not for the work of the task")
)

// PluginLister answers which plugins the bench's Claude Code has turned on for
// work in a folder. harness.PluginLister is one.
type PluginLister interface {
	Enabled(ctx context.Context, claudePath, dir string, toolDirs []string) ([]harness.EnabledPlugin, error)
}

// runIdentity is who one runner life of a task runs as: an agent, or the person
// who started the task. It holds the credentials the run was given, which are
// the only ones the run has.
type runIdentity struct {
	// work is dash.WorkAgent or dash.WorkPersonal.
	work        string
	credentials dash.RunCredentials
	// agent is the start line's account of the agent, nil for a personal run.
	agent *startAgent
	// restriction is what a personal run is kept from, nil when it is kept from
	// nothing.
	restriction *startRestriction
	// folder is the run's own folder, set once it has been made.
	folder runFolder
}

// workOf says whose credentials the task runs with. A Mission Control that
// names no work means an agent's when the task has an agent.
func workOf(task standards.TaskAssignedV1Payload) (string, error) {
	hasAgent := task.AgentID != nil
	switch {
	case task.Work == nil && hasAgent:
		return dash.WorkAgent, nil
	case task.Work == nil:
		return dash.WorkPersonal, nil
	case *task.Work == dash.WorkAgent && hasAgent:
		return dash.WorkAgent, nil
	case *task.Work == dash.WorkPersonal && !hasAgent:
		return dash.WorkPersonal, nil
	}
	return "", errUnknownWork
}

// secrets are the values that must not show in anything the bench reports.
func (r *runIdentity) secrets() []string {
	if r == nil {
		return nil
	}
	values := []string{r.credentials.Claude.Token}
	if r.credentials.GitHub != nil {
		values = append(values, r.credentials.GitHub.Token)
	}
	if jira := r.credentials.JiraLogin(); jira != nil {
		values = append(values, jira.Token)
	}
	return values
}

// environment are the variables that give the runner its credentials, and keep
// gh, git and flight-rules' Jira away from the logins of the bench. gh reads an
// empty config folder of the run's own. git's list of credential helpers is
// emptied, and holds only the run's own helper when the run has GitHub. An empty
// GIT_ASKPASS keeps git from asking any program for a login when no helper
// answers. The Jira variables are as jiraEnvironment says.
func (r *runIdentity) environment() []string {
	return r.environmentAt(r.folder.GHConfigDir(), r.folder.TokenPath(), r.folder.JiraTokenPath())
}

// environmentAt is environment with gh's config folder and the token files at
// the paths the runner sees them by.
func (r *runIdentity) environmentAt(ghConfigDir, tokenPath, jiraTokenPath string) []string {
	env := []string{
		"CLAUDE_CODE_OAUTH_TOKEN=" + r.credentials.Claude.Token,
		"OTEL_RESOURCE_ATTRIBUTES=dash.claude_token_id=" + r.credentials.Claude.TokenID,
		"GH_CONFIG_DIR=" + ghConfigDir,
		"GIT_CONFIG_KEY_0=credential.helper",
		"GIT_CONFIG_VALUE_0=",
		"GIT_ASKPASS=",
	}
	env = append(env, r.jiraEnvironment(jiraTokenPath)...)
	github := r.credentials.GitHub
	if github == nil {
		return append(env, "GIT_CONFIG_COUNT=1", "GH_TOKEN="+withoutGitHubToken)
	}

	env = append(env,
		"GIT_CONFIG_COUNT=2",
		"GIT_CONFIG_KEY_1=credential.https://github.com.helper",
		"GIT_CONFIG_VALUE_1="+gitHubCredentialHelper,
		"FLIGHT_RULES_GITHUB_APP_TOKEN_FILE="+tokenPath,
		"GH_TOKEN="+github.Token,
	)
	if github.Slug != "" {
		env = append(env, "FLIGHT_RULES_GITHUB_APP_SLUG="+github.Slug)
	}
	return env
}

// answers says whether the credentials are for the run's work. A Mission
// Control that serves agent tasks only names no work.
func (r *runIdentity) answers(credentials dash.RunCredentials) bool {
	if r.work == dash.WorkAgent && credentials.Work == "" {
		return true
	}
	return credentials.Work == r.work
}

// fetchIdentity asks Dash for the credentials of this claim's run. They are
// fetched before anything is done for the run, including each time a chat is
// resumed. An answer for other work is refused.
func (s *Supervisor) fetchIdentity(ctx context.Context, task standards.TaskAssignedV1Payload) (*runIdentity, error) {
	work, err := workOf(task)
	if err != nil {
		return nil, err
	}

	credentials, err := s.askCredentials(ctx, task)
	if err != nil {
		return nil, fmt.Errorf("fetch the run's credentials: %w", err)
	}
	identity := &runIdentity{work: work, credentials: credentials}
	if !identity.answers(credentials) {
		return nil, errOtherWork
	}
	return identity, nil
}

// askCredentials asks for the run's credentials, and asks again after a growing
// wait while Dash is out of reach or failing, so that a deploy of Dash or an
// outage behind it does not end the task. It stops when ctx ends.
func (s *Supervisor) askCredentials(ctx context.Context, task standards.TaskAssignedV1Payload) (dash.RunCredentials, error) {
	wait := s.credentialsRetry()
	for attempt := 1; ; attempt++ {
		call, cancel := context.WithTimeout(ctx, callTimeout)
		credentials, err := s.Link.RunCredentials(call, task.TaskID, task.ClaimID)
		cancel()

		if err == nil || attempt == credentialAttempts || ctx.Err() != nil || !isPassing(err) {
			return credentials, err
		}
		if !sleep(ctx, backoff.Delay(attempt, wait, wait<<(credentialAttempts-2))) {
			return credentials, err
		}
	}
}

// isPassing says whether the failure of a call to Dash may be gone when the call
// is made again: Dash was not reached, did not answer in time or said it failed.
// A refusal and an answer that cannot be used are not.
func isPassing(err error) bool {
	if status, ok := errors.AsType[*dash.StatusError](err); ok {
		return status.Status >= http.StatusInternalServerError
	}
	if _, ok := errors.AsType[net.Error](err); ok {
		return true
	}
	return errors.Is(err, context.DeadlineExceeded) || errors.Is(err, io.ErrUnexpectedEOF)
}

// describeAgent is the start line's account of the agent. The run turns on the
// agent's plugins and turns off every other plugin the bench has on in dir, save
// the one Dash follows the run by.
func (s *Supervisor) describeAgent(ctx context.Context, agentID string, credentials dash.RunCredentials, environment Environment, dir string) (*startAgent, error) {
	disabled, _, err := s.pluginsToTurnOff(ctx, environment, dir, "the agent", func(id string) bool {
		return id == harness.HeartbeatsPlugin || slices.Contains(credentials.Plugins, id)
	})
	if err != nil {
		return nil, err
	}

	return &startAgent{
		ID:             agentID,
		Name:           credentials.Name,
		Persona:        credentials.Persona,
		EnablePlugins:  append([]string{}, credentials.Plugins...),
		DisablePlugins: disabled,
	}, nil
}
