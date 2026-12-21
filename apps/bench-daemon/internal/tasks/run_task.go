package tasks

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harnessupdate"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/messageid"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	maxFailureUnits  = 2000
	stateRunning     = "running"
	stateWaiting     = "waiting-on-you"
	reasonOwner      = "owner"
	reasonLeaseLost  = "lease_lost"
	reasonShutdown   = "shutdown"
	codeRunnerError  = "runner_error"
	codeTimeLimit    = "time_limit"
	codeUnknownKind  = "unknown_kind"
	codeToolchain    = "toolchain_missing"
	codeNoClone      = "no_clone"
	outcomeDone      = "done"
	outcomeCancelled = "cancelled"
	outcomeTimedOut  = "timed_out"
)

// taskRun is one claimed task's life: from its claim to its result.
type taskRun struct {
	supervisor *Supervisor
	assigned   standards.TaskAssignedV1Payload
	startedAt  time.Time

	seq       int
	unsent    *unsentUpdate
	sessionID string
	artifact  *artifactLine
	result    *resultLine

	abort          context.CancelFunc
	stopping       bool
	killTimer      *time.Timer
	ownerCancelled bool
	leaseLost      bool
	timedOut       bool
	shutDown       bool
}

// unsentUpdate is the latest state Dash has not yet been told, because the call
// that carried it failed. The next renewal sends it again.
type unsentUpdate struct {
	state      string
	questionID *string
}

// runTask runs one claimed task to its end and reports it, unless the lease was
// lost or the daemon is stopping, when it reports nothing.
func (s *Supervisor) runTask(ctx context.Context, assigned standards.TaskAssignedV1) {
	run := &taskRun{supervisor: s, assigned: assigned.Payload, startedAt: s.now()}
	s.say("task %s: claimed", run.assigned.TaskID)

	if run.assigned.Kind != researchKind {
		run.fail(ctx, codeUnknownKind, fmt.Sprintf("this bench does not run %q tasks", run.assigned.Kind))
		return
	}

	renewal := time.NewTicker(s.leaseEvery())
	defer renewal.Stop()

	prepared := run.prepare(ctx, assigned, renewal)
	if prepared.released {
		defer func() {
			if err := s.Workspaces.Release(run.assigned.TaskID); err != nil {
				s.say("task %s: %v", run.assigned.TaskID, err)
			}
		}()
	}
	if run.leaseLost || run.shutDown {
		s.say("task %s: stopped before the runner started, nothing reported", run.assigned.TaskID)
		return
	}
	if run.ownerCancelled {
		run.report(ctx, run.resultPayload(standards.TaskResultV1PayloadOutcomeCancelled, nil))
		return
	}
	if prepared.err != nil {
		run.fail(ctx, prepared.code, prepared.err.Error())
		return
	}

	environment, dir := prepared.environment, prepared.dir
	runner, err := startChild(prepared.node, prepared.script, dir, s.runnerEnvironment(environment, run.assigned.TaskID))
	if err != nil {
		run.fail(ctx, codeRunnerError, err.Error())
		return
	}

	if err := runner.send(run.startLine(dir, environment.ClaudePath)); err != nil {
		s.say("task %s: %v", run.assigned.TaskID, err)
	}
	run.supervise(ctx, runner, renewal)
	if err := runner.wait(); err != nil {
		s.say("task %s: stop what the runner left running: %v", run.assigned.TaskID, err)
	}

	if run.leaseLost || run.shutDown {
		s.say("task %s: stopped, nothing reported", run.assigned.TaskID)
		return
	}
	run.report(ctx, run.outcome(runner))
}

// runnerEnvironment is the daemon's environment with the task's variables set
// and the toolchain's directories first on PATH.
func (s *Supervisor) runnerEnvironment(environment Environment, taskID string) []string {
	own := []string{"PATH", "AGENTIC_STATE_DIR", "DASH_STATE_DIR", "DASH_TASK_ID", "DASH_CLAUDE_PATH"}
	inherited := s.environ()

	var path string
	env := make([]string, 0, len(inherited)+len(own))
	for _, entry := range inherited {
		name, value, _ := strings.Cut(entry, "=")
		if name == "PATH" {
			path = value
		}
		if !slices.Contains(own, name) {
			env = append(env, entry)
		}
	}

	dirs := append(slices.Clone(environment.ToolDirs), filepath.SplitList(path)...)
	return append(env,
		"PATH="+strings.Join(dirs, string(filepath.ListSeparator)),
		"AGENTIC_STATE_DIR="+environment.AgenticStateDir,
		"DASH_STATE_DIR="+environment.DashStateDir,
		"DASH_TASK_ID="+taskID,
		"DASH_CLAUDE_PATH="+environment.ClaudePath,
	)
}

func (t *taskRun) startLine(dir, claudePath string) startLine {
	s := t.supervisor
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
	return startLine{
		Type:                "start",
		Protocol:            protocolVersion,
		TaskID:              t.assigned.TaskID,
		Question:            t.assigned.Question,
		Earlier:             earlier,
		CWD:                 dir,
		Links:               links,
		Repository:          t.assigned.Repository,
		Deadline:            t.startedAt.Add(s.timeLimit()).UTC().Truncate(time.Millisecond),
		TimeLimitMs:         s.timeLimit().Milliseconds(),
		PermissionTimeoutMs: s.permissionWait().Milliseconds(),
		ClaudePath:          claudePath,
	}
}

// supervise reads the runner's lines, renews the lease and enforces the limits
// until the runner's output ends.
func (t *taskRun) supervise(ctx context.Context, runner *child, renewal *time.Ticker) {
	s := t.supervisor
	limit := time.NewTimer(t.startedAt.Add(s.timeLimit() + s.limitGrace()).Sub(s.now()))
	defer limit.Stop()
	defer func() {
		if t.killTimer != nil {
			t.killTimer.Stop()
		}
	}()

	done := ctx.Done()
	lines := runner.lines
	for lines != nil {
		var kill <-chan time.Time
		if t.killTimer != nil {
			kill = t.killTimer.C
		}

		select {
		case event, open := <-lines:
			if !open {
				lines = nil
				continue
			}
			t.handle(ctx, runner, event)
		case <-renewal.C:
			t.renew(ctx, runner)
		case <-limit.C:
			t.timedOut = true
			t.stop(runner, reasonShutdown)
		case <-kill:
			t.killRunner(runner)
		case <-done:
			done = nil
			t.shutDown = true
			t.stop(runner, reasonShutdown)
		}
	}
}

// renew sends the update Dash has not yet heard, or else renews the lease.
func (t *taskRun) renew(ctx context.Context, runner *child) {
	if unsent := t.unsent; unsent != nil && t.update(ctx, runner, unsent.state, unsent.questionID) {
		return
	}
	lease, err := t.callLease(ctx, func(call context.Context) (dash.TaskLease, error) {
		return t.supervisor.Link.RenewTaskLease(call, t.assigned.TaskID, t.assigned.ClaimID)
	})
	t.noteLease(runner, lease, err)
}

// preparation is what getting a task ready to run produced: the toolchain's
// environment, the task's folder and the runner's command, or why it failed.
type preparation struct {
	environment Environment
	dir         string
	node        string
	script      string
	code        string
	err         error
	released    bool
}

// prepare gets the task ready while renewing its lease on each tick. Losing
// the lease or an owner's cancel stops the work in flight.
func (t *taskRun) prepare(ctx context.Context, assigned standards.TaskAssignedV1, renewal *time.Ticker) preparation {
	work, abort := context.WithCancel(ctx)
	defer abort()
	t.abort = abort

	done := make(chan preparation, 1)
	go func() {
		done <- t.supervisor.prepareTask(work, assigned)
	}()

	for {
		select {
		case prepared := <-done:
			return prepared
		case <-renewal.C:
			t.renew(ctx, nil)
		}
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

	prepared.dir, err = s.Workspaces.Prepare(ctx, assigned)
	if err != nil {
		prepared.code, prepared.err = codeRunnerError, err
		if errors.Is(err, ErrNoClone) {
			prepared.code = codeNoClone
		}
		return prepared
	}
	prepared.released = true

	prepared.node, prepared.script, err = s.Runner.Command(ctx)
	if err != nil {
		prepared.code, prepared.err = codeRunnerError, err
	}
	return prepared
}

func (t *taskRun) killRunner(runner *child) {
	if err := runner.kill(); err != nil {
		t.supervisor.say("task %s: kill the runner: %v", t.assigned.TaskID, err)
	}
}

// stop asks the runner, or the preparation when runner is nil, to stop and kills its process group when it has not
// after the cancel grace. A second stop changes nothing.
func (t *taskRun) stop(runner *child, reason string) {
	if t.stopping {
		return
	}
	t.stopping = true
	if runner == nil {
		t.supervisor.say("task %s: stopping the preparation (%s)", t.assigned.TaskID, reason)
		t.abort()
		return
	}
	t.supervisor.say("task %s: stopping the runner (%s)", t.assigned.TaskID, reason)
	if err := runner.send(cancelLine{Type: "cancel", Reason: reason}); err != nil {
		t.supervisor.say("task %s: %v", t.assigned.TaskID, err)
	}
	t.killTimer = time.NewTimer(t.supervisor.cancelGrace())
}

func (t *taskRun) callLease(ctx context.Context, call func(context.Context) (dash.TaskLease, error)) (dash.TaskLease, error) {
	ctx, cancel := context.WithTimeout(ctx, callTimeout)
	defer cancel()
	return call(ctx)
}

// noteLease acts on Dash's answer to a renewal or an update.
func (t *taskRun) noteLease(runner *child, lease dash.TaskLease, err error) {
	switch {
	case errors.Is(err, dash.ErrTaskLeaseLost):
		t.leaseLost = true
		t.stop(runner, reasonLeaseLost)
	case err != nil:
		t.supervisor.say("task %s: could not renew the lease: %v", t.assigned.TaskID, err)
	case lease.CancelRequested:
		t.ownerCancelled = true
		t.stop(runner, reasonOwner)
	}
}

func (t *taskRun) handle(ctx context.Context, runner *child, event lineEvent) {
	if event.err != nil {
		t.supervisor.say("task %s: %v", t.assigned.TaskID, event.err)
		return
	}

	switch line := event.line.(type) {
	case sessionLine:
		t.sessionID = line.SessionID
		t.update(ctx, runner, stateRunning, nil)
	case permissionWaitingLine:
		t.update(ctx, runner, stateWaiting, &line.QuestionID)
	case permissionSettledLine:
		t.update(ctx, runner, stateRunning, nil)
	case artifactLine:
		t.artifact = &line
	case resultLine:
		t.result = &line
	}
}

// update tells Dash the task's state, which also renews its lease. It answers
// whether Dash answered, so a caller whose update failed can renew the lease
// another way.
func (t *taskRun) update(ctx context.Context, runner *child, state string, questionID *string) bool {
	t.seq++
	payload := standards.TaskUpdateV1Payload{
		TaskID:     t.assigned.TaskID,
		ClaimID:    t.assigned.ClaimID,
		State:      state,
		QuestionID: questionID,
		Seq:        &t.seq,
	}
	if t.sessionID != "" {
		payload.SessionID = &t.sessionID
	}
	message := standards.TaskUpdateV1{
		SchemaVersion: standards.TaskUpdateV1Version,
		Kind:          "task.update",
		ID:            messageid.New(),
		EmittedAt:     t.supervisor.now().UTC(),
		Payload:       payload,
	}

	lease, err := t.callLease(ctx, func(call context.Context) (dash.TaskLease, error) {
		return t.supervisor.Link.ReportTaskUpdate(call, message)
	})
	answered := err == nil || errors.Is(err, dash.ErrTaskLeaseLost)
	t.unsent = nil
	if !answered {
		t.unsent = &unsentUpdate{state: state, questionID: questionID}
	}
	t.noteLease(runner, lease, err)
	return answered
}

// outcome decides what the task's result says, from what the runner reported,
// how the daemon stopped it and how it exited.
func (t *taskRun) outcome(runner *child) standards.TaskResultV1Payload {
	reported := t.result
	switch {
	case reported != nil && reported.Outcome == outcomeDone:
		return t.resultPayload(standards.TaskResultV1PayloadOutcomeDone, nil)
	case t.timedOut || (reported != nil && reported.Outcome == outcomeTimedOut):
		return t.resultPayload(standards.TaskResultV1PayloadOutcomeFailed, &standards.TaskResultV1PayloadFailure{
			Code:    codeTimeLimit,
			Message: "the task ran past its time limit",
		})
	case reported != nil && reported.Outcome == outcomeCancelled, reported == nil && t.ownerCancelled:
		return t.resultPayload(standards.TaskResultV1PayloadOutcomeCancelled, nil)
	case reported != nil:
		return t.resultPayload(standards.TaskResultV1PayloadOutcomeFailed, &standards.TaskResultV1PayloadFailure{
			Code:    cmp.Or(reported.FailureCode, codeRunnerError),
			Message: redacted(cmp.Or(strings.Join(reported.Errors, "; "), "the runner reported that the task failed")),
		})
	}

	message := cmp.Or(redacted(runner.stderr.String()), fmt.Sprintf("the runner exited without a result: %v", runner.waitErr))
	return t.resultPayload(standards.TaskResultV1PayloadOutcomeFailed, &standards.TaskResultV1PayloadFailure{
		Code:    codeRunnerError,
		Message: message,
	})
}

// resultPayload is the task.result payload for an outcome, with what the
// runner reported about the session, the answer and its cost.
func (t *taskRun) resultPayload(outcome standards.TaskResultV1PayloadOutcome, failed *standards.TaskResultV1PayloadFailure) standards.TaskResultV1Payload {
	payload := standards.TaskResultV1Payload{
		TaskID:    t.assigned.TaskID,
		ClaimID:   t.assigned.ClaimID,
		Outcome:   outcome,
		Failure:   failed,
		StartedAt: t.startedAt.UTC(),
		EndedAt:   t.supervisor.now().UTC(),
	}

	sessionID := t.sessionID
	if reported := t.result; reported != nil {
		sessionID = cmp.Or(reported.SessionID, sessionID)
		payload.CostUsd = reported.CostUSD
		payload.NumTurns = reported.NumTurns
		if outcome == standards.TaskResultV1PayloadOutcomeDone {
			if reported.Answer != "" {
				payload.Answer = &reported.Answer
			}
			if reported.ArtifactID != "" {
				payload.ArtifactID = &reported.ArtifactID
				payload.ArtifactVersion = reported.Version
			}
		}
	}
	if outcome == standards.TaskResultV1PayloadOutcomeDone && payload.ArtifactID == nil && t.artifact != nil && t.artifact.Verdict == "accepted" {
		payload.ArtifactID = &t.artifact.ArtifactID
		payload.ArtifactVersion = &t.artifact.Version
	}
	if sessionID != "" {
		payload.SessionID = &sessionID
	}
	return payload
}

// fail reports a task that never got a runner as failed.
func (t *taskRun) fail(ctx context.Context, code, message string) {
	t.report(ctx, t.resultPayload(standards.TaskResultV1PayloadOutcomeFailed, &standards.TaskResultV1PayloadFailure{
		Code:    code,
		Message: redacted(message),
	}))
}

// redacted masks secrets in text and keeps the end of it that Dash accepts.
func redacted(text string) string {
	return harnessupdate.TailUnits(text, maxFailureUnits)
}

// report sends the task's result, trying again while Dash is out of reach.
func (t *taskRun) report(ctx context.Context, payload standards.TaskResultV1Payload) {
	s := t.supervisor

	message := standards.TaskResultV1{
		SchemaVersion: standards.TaskResultV1Version,
		Kind:          "task.result",
		ID:            messageid.New(),
		EmittedAt:     s.now().UTC(),
		Payload:       payload,
	}

	for attempt := range resultAttempts {
		call, cancel := context.WithTimeout(ctx, callTimeout)
		err := s.Link.ReportTaskResult(call, message)
		cancel()

		switch {
		case err == nil:
			s.say("task %s: reported %s", payload.TaskID, payload.Outcome)
			return
		case errors.Is(err, dash.ErrTaskLeaseLost):
			s.say("task %s: Dash no longer holds this claim, result dropped", payload.TaskID)
			return
		case attempt == resultAttempts-1:
			s.say("task %s: could not report the result: %v", payload.TaskID, err)
			return
		}
		if !sleep(ctx, s.resultRetry()) {
			return
		}
	}
}
