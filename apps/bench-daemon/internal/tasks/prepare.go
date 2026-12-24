package tasks

import (
	"context"
	"errors"
	"path/filepath"
	"slices"
	"strings"
	"time"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// preparation is what getting a task ready to run produced: the toolchain's
// environment, the task's folder and the runner's command, or why it failed.
type preparation struct {
	environment  Environment
	dir          string
	node         string
	script       string
	code         string
	message      string
	err          error
	hasWorkspace bool

	// agent is nil for a task that runs with the bench's own credentials.
	agent *agentRun
}

// prepare gets the task ready while renewing its lease on each tick. Losing
// the lease, an owner's cancel, the time limit or the daemon stopping stops
// the work in flight.
// Stopping cancels the work too, so the work can answer before the loop sees
// the daemon stop; whichever came first, a stopped daemon means shutdown.
func (t *taskRun) prepare(ctx context.Context, assigned standards.TaskAssignedV1, renewal *time.Ticker, limit *time.Timer) preparation {
	work, abort := context.WithCancel(ctx)
	defer abort()
	t.abort = abort

	ready := make(chan preparation, 1)
	go func() {
		ready <- t.supervisor.prepareTask(work, assigned)
	}()

	done := ctx.Done()
	for {
		select {
		case prepared := <-ready:
			t.noteStopsDuringPreparation(ctx, limit)
			return prepared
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

// prepareTask makes what a runner needs, stopping at the first failure.
func (s *Supervisor) prepareTask(ctx context.Context, assigned standards.TaskAssignedV1) preparation {
	var prepared preparation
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

	prepared.dir, err = s.Workspaces.Prepare(ctx, assigned)
	if err != nil {
		prepared.code, prepared.err = codeRunnerError, err
		if errors.Is(err, ErrNoClone) {
			prepared.code = codeNoClone
			prepared.message = noCloneMessage(assigned.Payload.Repository)
		}
		return prepared
	}
	prepared.hasWorkspace = true

	prepared.node, prepared.script, err = s.Runner.Command(ctx)
	if err != nil {
		prepared.code, prepared.err = codeRunnerError, err
		return prepared
	}

	agentID := assigned.Payload.AgentID
	if agentID == nil {
		return prepared
	}
	credentials, err := s.fetchCredentials(ctx, assigned.Payload)
	if err != nil {
		prepared.code, prepared.err = codeCredentials, err
		return prepared
	}
	prepared.agent = &agentRun{credentials: credentials}
	prepared.agent.start, err = s.describeAgent(ctx, *agentID, credentials, prepared.environment, prepared.dir)
	if err != nil {
		prepared.code, prepared.err = codeRunnerError, err
	}
	return prepared
}

// noCloneMessage is what the owner reads when a linked task has no clone to
// run in.
func noCloneMessage(repository *string) string {
	if repository == nil {
		return "No clone of the repository on this bench"
	}
	return "No clone of " + *repository + " on this bench"
}

// runnerEnvironment is the daemon's environment with the task's variables set
// and the toolchain's directories first on PATH. No task inherits a credential
// from the daemon: an inherited Anthropic key would outrank the agent's Claude
// token. An agent's run gets its own credentials in their place, and also loses
// the switches that would send it to another model provider or address.
func (s *Supervisor) runnerEnvironment(environment Environment, taskID string, agent *agentRun, mission *missionRun) []string {
	own := []string{"PATH", "AGENTIC_STATE_DIR", "DASH_STATE_DIR", "DASH_TASK_ID", "DASH_CLAUDE_PATH", flightRulesConfig}
	credentials := []string{
		"CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "GH_TOKEN", "GITHUB_TOKEN",
		"FLIGHT_RULES_GITHUB_APP_TOKEN", "FLIGHT_RULES_GITHUB_APP_TOKEN_FILE", "FLIGHT_RULES_GITHUB_APP_SLUG",
	}
	dropped := slices.Concat(own, credentials)
	if agent != nil {
		dropped = append(dropped,
			"OTEL_RESOURCE_ATTRIBUTES", "ANTHROPIC_BASE_URL",
			"CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY", "CLAUDE_CODE_USE_MANTLE",
			"CLAUDE_CODE_USE_ANTHROPIC_AWS", "CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD",
		)
	}
	inherited := s.environ()

	var path string
	env := make([]string, 0, len(inherited)+len(dropped))
	for _, entry := range inherited {
		name, value, _ := strings.Cut(entry, "=")
		if name == "PATH" {
			path = value
		}
		if !slices.Contains(dropped, name) {
			env = append(env, entry)
		}
	}

	dirs := append(mission.toolDirs(environment.ToolDirs), filepath.SplitList(path)...)
	env = append(env,
		"PATH="+strings.Join(dirs, string(filepath.ListSeparator)),
		"AGENTIC_STATE_DIR="+environment.AgenticStateDir,
		"DASH_STATE_DIR="+environment.DashStateDir,
		"DASH_TASK_ID="+taskID,
		"DASH_CLAUDE_PATH="+environment.ClaudePath,
	)
	env = append(env, mission.environment()...)
	return append(env, agent.environment()...)
}

func (t *taskRun) startLine(dir, claudePath string, agent *agentRun) startLine {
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
	}
	if mission := t.assigned.Mission; mission != nil {
		start.Mission = &startMission{Scope: string(mission.Scope), ID: mission.ID}
	}
	if agent != nil {
		start.Agent = &agent.start
	}
	if t.isChat() {
		start.Kind = chatKind
		start.IdleTimeoutMs = t.idleTimeoutMs()
		start.ResumeSessionID = t.assigned.ResumeSessionID
	}
	return start
}
