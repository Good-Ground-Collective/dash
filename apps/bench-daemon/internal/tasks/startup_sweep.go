package tasks

import (
	"context"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	codeDaemonRestarted    = "daemon_restarted"
	messageDaemonRestarted = "the bench daemon stopped while it held this task, so the task was not finished"

	resumeWindow = 7 * 24 * time.Hour
)

// sweep deals with what an earlier run of the daemon left behind, once, before
// the first claim. A runner leads a process group of its own, so it can outlive
// a daemon that died: first every folder the workspaces remember is cleaned up,
// which stops the runner the ledger records in it, if that process is still the
// runner and not another that took its pid. A chat's folder is kept, so the
// chat can resume, unless nobody picked it up for resumeWindow. Then every task
// Dash still says this bench holds is over, and each is reported as failed,
// never run again, except a chat the ledger knows: its turn is reported
// interrupted if a runner was working in it, and the chat resumable.
func (s *Supervisor) sweep(ctx context.Context, held []dash.HeldTask) {
	chats, err := s.Workspaces.Sessions(context.WithoutCancel(ctx))
	if err != nil {
		s.say("could not read the chats the last run kept: %v", err)
	}
	if err := s.Workspaces.ReleaseAll(context.WithoutCancel(ctx)); err != nil {
		s.say("could not clean up after the last run: %v", err)
	}
	kept := s.dropExpiredChats(ctx, chats)

	for _, task := range held {
		if entry, ok := kept[task.TaskID]; ok && entry.ClaimID == task.ClaimID {
			s.reportInterrupted(ctx, task, entry)
		} else {
			s.reportHeld(ctx, task)
			if _, ok := kept[task.TaskID]; ok {
				s.releaseChatFolder(ctx, task.TaskID)
			}
		}
		if ctx.Err() != nil {
			return
		}
	}
}

// dropExpiredChats removes the folder of each resumable chat nobody picked up
// for resumeWindow, and answers the chats left, by task id.
func (s *Supervisor) dropExpiredChats(ctx context.Context, chats []LedgerEntry) map[string]LedgerEntry {
	kept := map[string]LedgerEntry{}
	for _, chat := range chats {
		expired := chat.State == sessionResumable && !chat.UpdatedAt.IsZero() && s.now().Sub(chat.UpdatedAt) > resumeWindow
		if !expired {
			kept[chat.TaskID] = chat
			continue
		}
		s.say("task %s: not resumed for %s, removing its folder", chat.TaskID, resumeWindow)
		if err := s.Workspaces.Release(context.WithoutCancel(ctx), chat.TaskID); err != nil {
			s.say("task %s: %v", chat.TaskID, err)
		}
	}
	return kept
}

// reportInterrupted tells Dash a chat this bench still held when the daemon
// stopped can be resumed. Dash has no interrupted state, so a turn that was
// running is only logged as interrupted.
func (s *Supervisor) reportInterrupted(ctx context.Context, task dash.HeldTask, entry LedgerEntry) {
	run := &taskRun{
		supervisor: s,
		assigned:   standards.TaskAssignedV1Payload{TaskID: task.TaskID, ClaimID: task.ClaimID, Kind: chatKind},
		sessionID:  entry.SessionID,
		seq:        entry.Seq,
		abort:      func() {},
	}
	if entry.State == sessionRunning {
		s.say("task %s: chat interrupted by the daemon stopping, reporting it resumable", task.TaskID)
	} else {
		s.say("task %s: chat held by this bench before it started, reporting it resumable", task.TaskID)
	}
	run.reportState(ctx, stateResumable)
}

// releaseChatFolder removes the folder of a chat Dash no longer lets this bench
// resume, because the claim it holds is not the one the chat was kept under.
func (s *Supervisor) releaseChatFolder(ctx context.Context, taskID string) {
	if err := s.Workspaces.Release(context.WithoutCancel(ctx), taskID); err != nil {
		s.say("task %s: %v", taskID, err)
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
