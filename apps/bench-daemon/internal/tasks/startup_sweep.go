package tasks

import (
	"context"
	"slices"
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
// never run again, except a chat the ledger knows under the same claim: the
// chat is reported resumable, and a turn its runner was working on is only
// logged as interrupted, because Dash has no interrupted state.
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
			s.releaseChatFolder(ctx, task.TaskID)
		}
		if ctx.Err() != nil {
			return
		}
	}
}

// dropExpiredChats removes the folder and ledger entry of each resumable chat
// nobody picked up for resumeWindow, and answers the chats left, by task id.
// A chat in the running state is never dropped.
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

// pruneExpiredChats runs dropExpiredChats over the chats the workspaces keep,
// while the Supervisor runs, so a daemon that is never restarted still frees
// the folders of chats nobody resumed.
func (s *Supervisor) pruneExpiredChats(ctx context.Context) {
	chats, err := s.Workspaces.Sessions(context.WithoutCancel(ctx))
	if err != nil {
		s.say("could not read the chats the bench keeps: %v", err)
		return
	}
	chats = slices.DeleteFunc(chats, func(chat LedgerEntry) bool { return s.isRunning(chat.TaskID) })
	s.dropExpiredChats(ctx, chats)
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

// releaseChatFolder removes the folder a held task reported failed may have
// left: a chat's, which the sweep keeps for a resume, when the claim Dash holds
// is not the one the chat was kept under or the ledger could not be read. A task
// with no folder is not an error.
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

// releaseClosedChats removes the folder and ledger entry of each resumable chat
// Dash no longer lists as open: the owner closed or cancelled it, so no message
// will resume it. Dash lists every chat of the bench that has not ended, so a
// chat it lists, whatever its state, is kept, and a Dash that lists none at all
// (nil) leaves every chat to the expiry. A chat being run is left alone.
func (s *Supervisor) releaseClosedChats(ctx context.Context, open []dash.OpenChat) {
	if open == nil {
		return
	}
	chats, err := s.Workspaces.Sessions(context.WithoutCancel(ctx))
	if err != nil {
		s.say("could not read the chats the bench keeps: %v", err)
		return
	}
	for _, chat := range chats {
		listed := slices.ContainsFunc(open, func(listing dash.OpenChat) bool { return listing.TaskID == chat.TaskID })
		if chat.State != sessionResumable || listed || s.isRunning(chat.TaskID) {
			continue
		}
		s.say("task %s: the chat was closed, removing its folder", chat.TaskID)
		if err := s.Workspaces.Release(context.WithoutCancel(ctx), chat.TaskID); err != nil {
			s.say("task %s: %v", chat.TaskID, err)
		}
	}
}
