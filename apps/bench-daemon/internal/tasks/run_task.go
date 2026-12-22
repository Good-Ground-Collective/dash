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

	messageTimeLimit = "the task ran past its time limit"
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

// limitAt is the instant the task's time limit and its grace have both passed.
func (t *taskRun) limitAt() time.Time {
	s := t.supervisor
	return t.startedAt.Add(s.timeLimit() + s.limitGrace())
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

	limit := time.NewTimer(run.limitAt().Sub(s.now()))
	defer limit.Stop()

	prepared := run.prepare(ctx, assigned, renewal, limit)
	if prepared.hasWorkspace {
		defer func() {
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
		s.recordRunner(ctx, run.assigned.TaskID, runner)
	}
	if err := runner.send(run.startLine(dir, environment.ClaudePath)); err != nil {
		s.say("task %s: %v", run.assigned.TaskID, err)
	}
	run.supervise(ctx, runner, renewal, limit)
	if err := runner.wait(); err != nil {
		s.say("task %s: stop what the runner left running: %v", run.assigned.TaskID, err)
	}

	if run.leaseLost || run.shutDown {
		s.say("task %s: stopped, nothing reported", run.assigned.TaskID)
		return
	}
	run.report(ctx, run.outcome(runner))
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
