package tasks

import (
	"cmp"
	"context"
	"fmt"
	"time"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	maxFailureUnits  = 2000
	stateRunning     = "running"
	stateWaiting     = "waiting-on-you"
	stateResumable   = "resumable"
	reasonOwner      = "owner"
	reasonLeaseLost  = "lease_lost"
	reasonShutdown   = "shutdown"
	codeRunnerError  = "runner_error"
	codeTimeLimit    = "time_limit"
	codeSilenceLimit = "silence_limit"
	codeUnknownKind  = "unknown_kind"
	codeToolchain    = "toolchain_missing"
	codeNoClone      = "no_clone"
	outcomeDone      = "done"
	outcomeCancelled = "cancelled"
	outcomeTimedOut  = "timed_out"

	messageTimeLimit    = "the task ran past its time limit"
	messageSilenceLimit = "the chat's runner wrote nothing for longer than its silence limit"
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
	silent         bool
	shutDown       bool

	idle      *idleLine
	suspended bool

	// costUSD and turns total every runner life of a chat that has ended.
	costUSD float64
	turns   int
}

// unsentUpdate is the latest state Dash has not yet been told, because the call
// that carried it failed. The next renewal sends it again.
type unsentUpdate struct {
	state      string
	questionID *string
}

// runTask runs one claimed task to its end and reports it, unless the lease was
// lost or the daemon is stopping, when it reports nothing. A chat whose runner
// leaves idle does not end: it is reported resumable and keeps its folder, and
// runTask returns, which gives the slot back.
func (s *Supervisor) runTask(ctx context.Context, assigned standards.TaskAssignedV1) {
	run := &taskRun{supervisor: s, assigned: assigned.Payload, startedAt: s.now()}
	s.say("task %s: claimed", run.assigned.TaskID)

	if run.assigned.Kind != researchKind && run.assigned.Kind != chatKind {
		run.fail(ctx, codeUnknownKind, fmt.Sprintf("this bench does not run %q tasks", run.assigned.Kind))
		return
	}

	if run.isChat() && run.assigned.ResumeSessionID != nil {
		run.sessionID = *run.assigned.ResumeSessionID
	}
	run.loadTotals(ctx)

	renewal := time.NewTicker(s.leaseEvery())
	defer renewal.Stop()

	limit := run.newLimitTimer()
	defer limit.Stop()

	prepared := run.prepare(ctx, assigned, renewal, limit)
	if prepared.hasWorkspace {
		defer func() {
			if run.keepsFolder() {
				return
			}
			if err := s.Workspaces.Release(context.WithoutCancel(ctx), run.assigned.TaskID); err != nil {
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
	if run.timedOut {
		run.fail(ctx, codeTimeLimit, messageTimeLimit)
		return
	}
	if prepared.err != nil {
		run.fail(ctx, prepared.code, cmp.Or(prepared.message, prepared.err.Error()))
		return
	}

	environment, dir := prepared.environment, prepared.dir
	runner, err := startChild(ctx, prepared.node, prepared.script, dir, s.runnerEnvironment(environment, run.assigned.TaskID))
	if err != nil {
		run.fail(ctx, codeRunnerError, err.Error())
		return
	}

	if prepared.hasWorkspace {
		run.remember(ctx, sessionRunning)
		s.recordRunner(ctx, run.assigned.TaskID, runner)
	}
	if err := runner.send(run.startLine(dir, environment.ClaudePath)); err != nil {
		s.say("task %s: %v", run.assigned.TaskID, err)
	}
	run.noteOutput(limit)
	run.supervise(ctx, runner, renewal, limit)
	if err := runner.wait(); err != nil {
		s.say("task %s: stop what the runner left running: %v", run.assigned.TaskID, err)
	}

	if run.leaseLost || run.shutDown {
		s.say("task %s: stopped, nothing reported", run.assigned.TaskID)
		return
	}
	if run.leavesIdle() {
		run.suspend(ctx)
		return
	}
	run.report(ctx, run.outcome(runner))
}

// leavesIdle says whether the runner left a chat that can be resumed: it went
// idle on its own, with no result and no stop from the daemon or the owner.
func (t *taskRun) leavesIdle() bool {
	return t.isChat() && t.idle != nil && t.result == nil && !t.stopping
}

// keepsFolder says whether the task's folder outlives runTask. A chat's does
// while it waits to be resumed and while the daemon stops, and is removed once
// the task is cancelled, closed or has failed.
func (t *taskRun) keepsFolder() bool {
	return t.isChat() && (t.suspended || t.shutDown)
}

// suspend ends a chat's runner life: the session is written to the ledger and
// only then reported resumable, because Dash refuses everything the bench says
// of the chat after that.
func (t *taskRun) suspend(ctx context.Context) {
	t.sessionID = cmp.Or(t.idle.SessionID, t.sessionID)
	if t.idle.CostUSD != nil {
		t.costUSD += *t.idle.CostUSD
	}
	t.turns += t.idle.turns()
	t.suspended = true
	t.remember(ctx, sessionResumable)
	t.reportState(ctx, stateResumable)
}

// reportState tells Dash the task's state, trying again while Dash is out of
// reach, as report does for a result.
func (t *taskRun) reportState(ctx context.Context, state string) {
	s := t.supervisor
	for attempt := range resultAttempts {
		if t.update(ctx, nil, state, nil) {
			s.say("task %s: reported %s", t.assigned.TaskID, state)
			return
		}
		if attempt == resultAttempts-1 {
			s.say("task %s: could not report %s", t.assigned.TaskID, state)
			return
		}
		if !sleep(ctx, s.resultRetry()) {
			s.say("task %s: stopping, %s not reported", t.assigned.TaskID, state)
			return
		}
	}
}

// loadTotals picks up the cost, turns and last seq the earlier lives of a chat
// being resumed had, from the ledger.
func (t *taskRun) loadTotals(ctx context.Context) {
	if !t.isChat() {
		return
	}
	s := t.supervisor
	entries, err := s.Workspaces.Sessions(context.WithoutCancel(ctx))
	if err != nil {
		s.say("task %s: could not read the earlier cost: %v", t.assigned.TaskID, err)
		return
	}
	for _, entry := range entries {
		if entry.TaskID == t.assigned.TaskID {
			t.costUSD, t.turns, t.seq = entry.CostUSD, entry.Turns, entry.Seq
		}
	}
}

// remember writes a chat's session to the workspaces' ledger.
func (t *taskRun) remember(ctx context.Context, state string) {
	if !t.isChat() {
		return
	}
	s := t.supervisor
	err := s.Workspaces.Remember(context.WithoutCancel(ctx), t.assigned.TaskID, Session{
		ClaimID:   t.assigned.ClaimID,
		SessionID: t.sessionID,
		State:     state,
		At:        s.now(),
		CostUSD:   t.costUSD,
		Turns:     t.turns,
	})
	if err != nil {
		s.say("task %s: could not record the session: %v", t.assigned.TaskID, err)
	}
}

// rememberSeq writes the last seq sent for a chat to the ledger, so a later
// life or daemon continues from it. Only the seq changes.
func (t *taskRun) rememberSeq(ctx context.Context) {
	if !t.isChat() {
		return
	}
	s := t.supervisor
	if err := s.Workspaces.Remember(context.WithoutCancel(ctx), t.assigned.TaskID, Session{Seq: t.seq}); err != nil {
		s.say("task %s: could not record the update seq: %v", t.assigned.TaskID, err)
	}
}

// recordRunner tells the workspaces which process is the task's runner, so a
// daemon that starts after this one died can stop it. A runner that cannot be
// recorded still runs, and is not stopped by that daemon.
func (s *Supervisor) recordRunner(ctx context.Context, taskID string, runner *child) {
	process, err := NewRunnerProcess(runner.pid())
	if err == nil {
		err = s.Workspaces.Started(context.WithoutCancel(ctx), taskID, process)
	}
	if err != nil {
		s.say("task %s: could not record the runner for the next start: %v", taskID, err)
	}
}
