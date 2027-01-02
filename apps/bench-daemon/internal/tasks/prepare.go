package tasks

import (
	"context"
	"errors"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// sandboxVariable tells a run whether it works in a container or on the host.
const sandboxVariable = "DASH_TASK_SANDBOX"

var errGitUnusable = errors.New("the git of this bench cannot be used for a run")

// preparation is what getting a task ready to run produced: the toolchain's
// environment, the task's folder and the runner's command, or why it failed.
type preparation struct {
	environment Environment
	dir         string
	node        string
	script      string
	code        string
	message     string
	err         error
	// holdsFolder says the task may have a folder: one made now, or one a chat
	// kept from an earlier claim. keepsFolder says whether runTask releases it.
	holdsFolder bool

	// stack is nil until the task's stack is built.
	stack *sandbox.Stack

	// identity is nil until the run's credentials have been fetched.
	identity *runIdentity

	// hostWork is set for a task that ends because it was run outside a
	// container, and author is who a boxed run commits as.
	hostWork *HostWork
	author   GitAuthor
}

// prepare gets the task ready while renewing its lease. A boxed task is one
// with a claim for a container.
func (t *taskRun) prepare(ctx context.Context, assigned standards.TaskAssignedV1, claim boxClaim, renewal *time.Ticker, limit *time.Timer) preparation {
	var prepared preparation
	t.whileRenewing(ctx, renewal, limit, func(work context.Context) {
		if t.boxed {
			prepared = t.supervisor.prepareBoxed(work, assigned, claim)
			return
		}
		prepared = t.supervisor.prepareTask(work, assigned)
	})
	return prepared
}

// whileRenewing runs work while renewing the task's lease on each tick. Losing
// the lease, an owner's cancel, the time limit or the daemon stopping stops
// the work in flight.
// Stopping cancels the work too, so the work can answer before the loop sees
// the daemon stop; whichever came first, a stopped daemon means shutdown.
func (t *taskRun) whileRenewing(ctx context.Context, renewal *time.Ticker, limit *time.Timer, work func(context.Context)) {
	working, abort := context.WithCancel(ctx)
	defer abort()
	t.abort = abort

	finished := make(chan struct{})
	go func() {
		defer close(finished)
		work(working)
	}()

	done := ctx.Done()
	for {
		select {
		case <-finished:
			t.noteStopsDuringPreparation(ctx, limit)
			return
		case <-renewal.C:
			t.renew(ctx, nil)
		case <-limit.C:
			t.limitReached()
			t.stop(nil, codeTimeLimit)
		case <-done:
			done = nil
			t.shutDown = true
			t.stop(nil, reasonShutdown)
		}
	}
}

// noteStopsDuringPreparation records a stop that came due while the work was
// finishing. A select picks at random among the ready cases, so the work can
// win over a time limit or a stopped daemon that came due as well.
func (t *taskRun) noteStopsDuringPreparation(ctx context.Context, limit *time.Timer) {
	if ctx.Err() != nil {
		t.shutDown = true
		return
	}
	if t.isChat() {
		return
	}
	select {
	case <-limit.C:
		t.timedOut = true
		return
	default:
	}
	if !t.supervisor.now().Before(t.limitAt()) {
		t.timedOut = true
	}
}

// prepareTask makes what a runner needs, stopping at the first failure. The
// run's credentials are fetched before its folder is made, so that a run which
// cannot have them touches no clone. git is looked at again before that, since
// it may have changed since the task was claimed.
func (s *Supervisor) prepareTask(ctx context.Context, assigned standards.TaskAssignedV1) preparation {
	prepared := preparation{holdsFolder: assigned.Payload.Kind == chatKind}
	var err error

	prepared.environment, err = s.Env.Environment(ctx)
	if err != nil {
		prepared.code, prepared.err = codeToolchain, err
		return prepared
	}
	if assigned.Payload.Mission != nil && prepared.environment.FlightRulesPath == "" {
		prepared.code, prepared.err = codeToolchain, errNoFlightRules
		return prepared
	}

	if reason, blocked := s.gitBlocker(ctx); blocked {
		prepared.code, prepared.message, prepared.err = codeToolchain, reason, errGitUnusable
		return prepared
	}
	if ctx.Err() != nil {
		prepared.err = ctx.Err()
		return prepared
	}

	prepared.identity, err = s.fetchIdentity(ctx, assigned.Payload)
	if err != nil {
		prepared.code, prepared.err = codeCredentials, err
		return prepared
	}

	reused := s.reusesFolder(ctx, assigned.Payload.TaskID)

	prepared.dir, err = s.Workspaces.Prepare(ctx, assigned)
	if err != nil {
		prepared.code, prepared.err = codeRunnerError, err
		if errors.Is(err, ErrNoClone) {
			prepared.code = codeNoClone
			prepared.message = noCloneMessage(assigned.Payload.Repository)
		}
		return prepared
	}
	prepared.holdsFolder = true
	reused = reused || s.madeFromSavedWork(ctx, assigned.Payload.TaskID)

	prepared.stack, err = s.buildStack(ctx, assigned.Payload, prepared.dir, reused, false)
	if err != nil {
		prepared.code, prepared.message, prepared.err = stackFailure(err)
		return prepared
	}

	prepared.node, prepared.script, err = s.Runner.Command(ctx)
	if err != nil {
		prepared.code, prepared.err = codeRunnerError, err
		return prepared
	}

	switch identity := prepared.identity; {
	case identity.work == dash.WorkAgent:
		identity.agent, err = s.describeAgent(ctx, *assigned.Payload.AgentID, identity.credentials, prepared.environment, prepared.dir)
	case identity.credentials.Restricted:
		identity.restriction, err = s.describeRestriction(ctx, prepared.environment, prepared.dir)
	}
	if err != nil {
		prepared.code, prepared.err = codeRunnerError, err
	}
	return prepared
}

// gitBlocker asks whether the git a run would use may be used. A check cut short
// by the task stopping answers nothing, so the task ends as it was stopped.
func (s *Supervisor) gitBlocker(ctx context.Context) (reason string, blocked bool) {
	if s.GitVersion == nil {
		return "", false
	}
	reason, blocked = s.GitVersion.Blocker(ctx)
	if ctx.Err() != nil {
		return "", false
	}
	return reason, blocked
}

// noCloneMessage is what the owner reads when a linked task has no clone to
// run in.
func noCloneMessage(repository *string) string {
	if repository == nil {
		return "No clone of the repository on this bench"
	}
	return "No clone of " + *repository + " on this bench"
}

// runnerEnvironment is the environment of a runner on the host: the daemon's
// environment with the task's variables set and the toolchain's directories
// first on PATH. No run inherits a credential from the daemon, a switch that
// would send it to another model provider or address, or a setting that would
// lead gh or git to a login of the bench. The run's own credentials go in their
// place. A run whose state is marked boxed also inherits no telemetry setting,
// so nothing leads it to the bench's metrics tee, which forwards with the
// bench's key whatever session an export names.
func (s *Supervisor) runnerEnvironment(environment Environment, taskID string, identity *runIdentity, mission *missionRun) []string {
	inherited := s.environ()

	env := make([]string, 0, len(inherited))
	for _, entry := range inherited {
		name, _, _ := strings.Cut(entry, "=")
		if !isDropped(name) && !(environment.Boxed && isTelemetry(name)) {
			env = append(env, entry)
		}
	}

	env = append(env,
		"PATH="+runnerPath(environment.ToolDirs, mission, inherited),
		"AGENTIC_STATE_DIR="+environment.AgenticStateDir,
		"DASH_STATE_DIR="+environment.DashStateDir,
		"DASH_TASK_ID="+taskID,
		sandboxVariable+"="+sandboxHost,
		"DASH_CLAUDE_PATH="+environment.ClaudePath,
	)
	env = append(env, mission.environment()...)
	return append(env, identity.environment()...)
}

// runnerPath is the PATH of a runner: the toolchain's directories, for a
// mission the one of flight-rules too, and then the daemon's own. An entry that
// is not absolute is left out, since it would name a folder of the task.
func runnerPath(toolDirs []string, mission *missionRun, inherited []string) string {
	var own string
	for _, entry := range inherited {
		if name, value, _ := strings.Cut(entry, "="); name == "PATH" {
			own = value
		}
	}
	dirs := append(mission.toolDirs(toolDirs), filepath.SplitList(own)...)
	dirs = slices.DeleteFunc(dirs, func(dir string) bool { return !filepath.IsAbs(dir) })
	return strings.Join(dirs, string(filepath.ListSeparator))
}

// isTelemetry says whether the variable sets up what a run exports about itself.
func isTelemetry(name string) bool {
	return name == "CLAUDE_CODE_ENABLE_TELEMETRY" || strings.HasPrefix(name, "OTEL_")
}

// isDropped says whether the daemon's variable of this name is kept from a
// runner: it is one the daemon sets for the run, or one that carries or leads
// to a credential.
func isDropped(name string) bool {
	switch name {
	case "PATH", "AGENTIC_STATE_DIR", "DASH_STATE_DIR", "DASH_TASK_ID", "DASH_CLAUDE_PATH", sandboxVariable, flightRulesConfig,
		"CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "GH_TOKEN", "GITHUB_TOKEN",
		"FLIGHT_RULES_GITHUB_APP_TOKEN", "FLIGHT_RULES_GITHUB_APP_TOKEN_FILE", "FLIGHT_RULES_GITHUB_APP_SLUG",
		"OTEL_RESOURCE_ATTRIBUTES", "ANTHROPIC_BASE_URL",
		"ANTHROPIC_CUSTOM_HEADERS", "ANTHROPIC_UNIX_SOCKET", "ANTHROPIC_PROFILE", "ANTHROPIC_FEDERATION_RULE_ID",
		"ANTHROPIC_IDENTITY_TOKEN", "ANTHROPIC_IDENTITY_TOKEN_FILE", "CLAUDE_CODE_USE_GATEWAY",
		"CLAUDE_CODE_HOST_CREDS_FILE", "CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR", "CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR",
		"CLAUDE_CODE_OAUTH_REFRESH_TOKEN", "CLAUDE_CODE_SESSION_ACCESS_TOKEN",
		"CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY", "CLAUDE_CODE_USE_MANTLE",
		"CLAUDE_CODE_USE_ANTHROPIC_AWS", "CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD",
		"GH_CONFIG_DIR", "GH_HOST", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN",
		"GIT_CONFIG_COUNT", "GIT_CONFIG_PARAMETERS", "GIT_ASKPASS", "SSH_ASKPASS":
		return true
	}
	return strings.HasPrefix(name, "GIT_CONFIG_KEY_") || strings.HasPrefix(name, "GIT_CONFIG_VALUE_")
}

// startLine is the first line of a runner working in dir.
func (t *taskRun) startLine(dir, claudePath string, agent *startAgent) startLine {
	earlier := make([]earlierTurn, 0, len(t.assigned.Earlier))
	for _, turn := range t.assigned.Earlier {
		earlier = append(earlier, earlierTurn{Question: turn.Question, Answer: turn.Answer})
	}

	links := startLinks{
		Initiative: t.assigned.Links.Initiative,
		Epic:       t.assigned.Links.Epic,
		Ticket:     t.assigned.Links.Ticket,
		Repository: t.assigned.Repository,
	}
	start := startLine{
		Type:                "start",
		Protocol:            protocolVersion,
		TaskID:              t.assigned.TaskID,
		Question:            t.assigned.Question,
		Earlier:             earlier,
		CWD:                 dir,
		Links:               links,
		Repository:          t.assigned.Repository,
		Deadline:            t.startedAt.Add(t.timeLimit()).UTC().Truncate(time.Millisecond),
		TimeLimitMs:         t.timeLimit().Milliseconds(),
		PermissionTimeoutMs: t.permissionWait().Milliseconds(),
		ClaudePath:          claudePath,
		Agent:               agent,
	}
	if mission := t.assigned.Mission; mission != nil {
		start.Mission = &startMission{Scope: string(mission.Scope), ID: mission.ID}
	}
	if t.isChat() {
		start.Kind = chatKind
		start.IdleTimeoutMs = t.idleTimeoutMs()
		start.ResumeSessionID = t.assigned.ResumeSessionID
		if model := t.assigned.Model; model != nil {
			start.Model = *model
		}
		if effort := t.assigned.Effort; effort != nil {
			start.Effort = *effort
		}
	}
	return start
}
