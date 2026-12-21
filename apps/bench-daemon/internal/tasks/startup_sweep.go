package tasks

import (
	"context"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	codeDaemonRestarted    = "daemon_restarted"
	messageDaemonRestarted = "the bench daemon stopped while it held this task, so the task was not finished"
)

// Sweeper is a Workspaces that remembers the folders it made, so it can clean
// up the ones an earlier run of the daemon left behind.
type Sweeper interface {
	// ReleaseAll cleans up every folder left from an earlier run. A folder it
	// could not clean up is an error, and stays remembered.
	ReleaseAll(ctx context.Context) error
}

// sweep deals with what an earlier run of the daemon left behind, once, before
// the first claim. Runners die with the daemon's process group, so every task
// Dash still says this bench holds is over: each is reported as failed, never
// run again. Then every folder the workspaces remember is removed.
func (s *Supervisor) sweep(ctx context.Context, held []dash.HeldTask) {
	for _, task := range held {
		s.reportHeld(ctx, task)
		if ctx.Err() != nil {
			return
		}
	}

	sweeper, ok := s.Workspaces.(Sweeper)
	if !ok {
		return
	}
	if err := sweeper.ReleaseAll(context.WithoutCancel(ctx)); err != nil {
		s.say("could not clean up after the last run: %v", err)
	}
}

func (s *Supervisor) reportHeld(ctx context.Context, task dash.HeldTask) {
	now := s.now().UTC()
	run := &taskRun{supervisor: s}
	s.say("task %s: held by this bench before it started, reporting it failed", task.TaskID)
	run.report(ctx, standards.TaskResultV1Payload{
		TaskID:    task.TaskID,
		ClaimID:   task.ClaimID,
		Outcome:   standards.TaskResultV1PayloadOutcomeFailed,
		Failure:   &standards.TaskResultV1PayloadFailure{Code: codeDaemonRestarted, Message: messageDaemonRestarted},
		StartedAt: now,
		EndedAt:   now,
	})
}
