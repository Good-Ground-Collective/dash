package tasks

import (
	"context"
	"errors"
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
// chat can resume, unless nobody picked it up for resumeWindow since it last
// ran, when its work is saved and its folder removed. Then every task
// Dash still says this bench holds is over, and each is reported as failed,
// never run again, except a chat the ledger knows under the same claim: the
// chat is reported resumable, and a turn its runner was working on is only
// logged as interrupted, because Dash has no interrupted state.
func (s *Supervisor) sweep(ctx context.Context, held []dash.HeldTask) {
	s.removeLeftoverStacks(ctx)
	chats, err := s.Workspaces.Sessions(context.WithoutCancel(ctx))
	if err != nil {
		s.say("could not read the chats the last run kept: %v", err)
	}
	if err := s.Workspaces.ReleaseAll(context.WithoutCancel(ctx), s.now()); err != nil {
		s.say("could not clean up after the last run: %v", err)
	}
	s.removeLeftoverRunFiles(context.WithoutCancel(ctx))
	kept := s.dropExpiredChats(ctx, chats)
	s.forgetInterrupted(ctx, held)

	for _, task := range held {
		if entry, ok := kept[task.TaskID]; ok && entry.ClaimID == task.ClaimID {
			s.reportInterrupted(ctx, task, entry)
		} else if s.reportHeld(ctx, task) {
			s.releaseChatFolder(ctx, task.TaskID)
		}
		if ctx.Err() != nil {
			return
		}
	}
}

// forgetInterrupted drops what the clean-up kept to tell of tasks Dash does not
// hold the bench to any more.
func (s *Supervisor) forgetInterrupted(ctx context.Context, held []dash.HeldTask) {
	if s.Boxing == nil {
		return
	}
	ids := make([]string, len(held))
	for i, task := range held {
		ids[i] = task.TaskID
	}
	if err := s.Boxing.Workspaces.ForgetInterrupted(context.WithoutCancel(ctx), ids); err != nil {
		s.say("could not clean up after the last run: %v", err)
	}
}

// removeLeftoverRunFiles deletes the run folders and mission configs of runs an
// earlier daemon did not see end. No run of this daemon has started yet, so
// every one is stale. The environment's error is ignored, as the state folders
// are answered with it.
func (s *Supervisor) removeLeftoverRunFiles(ctx context.Context) {
	environment, _ := s.Env.Environment(ctx)
	err := errors.Join(removeRunFolders(environment.AgenticStateDir), removeMissionConfigs(environment.DashStateDir))
	if err != nil {
		s.say("could not clean up after the last run: %v", err)
	}
}

// dropExpiredChats shelves each resumable chat nobody picked up for
// resumeWindow, and answers the chats the workspaces still know, by task id. A
// chat in the running state is never dropped, and one already shelved is left
// as it is.
func (s *Supervisor) dropExpiredChats(ctx context.Context, chats []LedgerEntry) map[string]LedgerEntry {
	kept := map[string]LedgerEntry{}
	for _, chat := range chats {
		kept[chat.TaskID] = chat
		expired := chat.State == sessionResumable && !chat.UpdatedAt.IsZero() && s.now().Sub(chat.UpdatedAt) > resumeWindow
		if !expired || (chat.Disposable && !present(chat.Dir)) {
			continue
		}
		s.say("task %s: not resumed for %s, saving its work and removing its folder", chat.TaskID, resumeWindow)
		if err := s.Workspaces.Shelve(context.WithoutCancel(ctx), chat.TaskID); err != nil {
			s.say("task %s: %v", chat.TaskID, err)
		}
		if !s.knowsChat(ctx, chat.TaskID) {
			delete(kept, chat.TaskID)
		}
	}
	return kept
}

// knowsChat says whether the workspaces still have the chat's entry. One that
// cannot be read is taken to be there, so the chat is not reported failed.
func (s *Supervisor) knowsChat(ctx context.Context, taskID string) bool {
	chats, err := s.Workspaces.Sessions(context.WithoutCancel(ctx))
	if err != nil {
		s.say("could not read the chats the bench keeps: %v", err)
		return true
	}
	return slices.ContainsFunc(chats, func(chat LedgerEntry) bool { return chat.TaskID == taskID })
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
// is not the one the chat was kept under or the ledger could not be read. It is
// called only once Dash has accepted the failure, so a chat Dash may still
// offer again keeps its folder. A task with no folder is not an error.
func (s *Supervisor) releaseChatFolder(ctx context.Context, taskID string) {
	if err := s.Workspaces.Release(context.WithoutCancel(ctx), taskID); err != nil {
		s.say("task %s: %v", taskID, err)
	}
}

// reportHeld reports a task held since before this start as failed, and answers
// whether Dash accepted that.
func (s *Supervisor) reportHeld(ctx context.Context, task dash.HeldTask) bool {
	now := s.now().UTC()
	run := &taskRun{supervisor: s}
	message := messageDaemonRestarted
	if s.Boxing != nil {
		if work, found := s.Boxing.Workspaces.Interrupted(task.TaskID); found {
			message += ". " + work.described(task.TaskID, false)
		}
	}
	s.say("task %s: held by this bench before it started, reporting it failed", task.TaskID)
	return run.report(ctx, standards.TaskResultV1Payload{
		TaskID:    task.TaskID,
		ClaimID:   task.ClaimID,
		Outcome:   standards.TaskResultV1PayloadOutcomeFailed,
		Failure:   &standards.TaskResultV1PayloadFailure{Code: codeDaemonRestarted, Message: run.redacted(message)},
		StartedAt: now,
		EndedAt:   now,
	})
}
