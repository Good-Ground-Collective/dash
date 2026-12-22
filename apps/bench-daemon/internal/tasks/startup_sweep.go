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

// sweep deals with what an earlier run of the daemon left behind, once, before
// the first claim. A runner leads a process group of its own, so it can outlive
// a daemon that died: first every folder the workspaces remember is cleaned up,
// which stops the runner the ledger records in it, if that process is still the
// runner and not another that took its pid. Then every task Dash still says
// this bench holds is over, and each is reported as failed, never run again.
func (s *Supervisor) sweep(ctx context.Context, held []dash.HeldTask) {
	if err := s.Workspaces.ReleaseAll(context.WithoutCancel(ctx)); err != nil {
		s.say("could not clean up after the last run: %v", err)
	}

	for _, task := range held {
		s.reportHeld(ctx, task)
		if ctx.Err() != nil {
			return
		}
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
