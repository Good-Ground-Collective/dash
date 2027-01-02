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

// cleanUpBeforePolling deals with what an earlier run of the daemon left on
// this machine, once, before Dash is asked for tasks, so that it happens when
// Dash cannot be reached too. Containers and networks go first. A runner leads a
// process group of its own, so it can outlive a daemon that died: every folder
// the workspaces remember is then cleaned up, which stops the runner the ledger
// records in it, if that process is still the runner and not another that took
// its pid. A chat's folder is kept, so the chat can resume, unless nobody
// picked it up for resumeWindow since it last ran, when its work is saved and
// its folder removed. An engine that does not answer the sweep within its limit
// keeps Dash from being asked for that long and no longer. One that did answer,
// even if something could not be removed, is waited for, to clear those chats
// and end run states, for at most the limit once more. So the clean-up delays
// Dash by twice the limit at most, however many tasks and chats there are; the
// poll's own check of the engine comes after it.
func (s *Supervisor) cleanUpBeforePolling(ctx context.Context) {
	s.mu.Lock()
	swept := !s.keeping.tried.IsZero()
	s.mu.Unlock()
	if !swept {
		s.SweepLeftovers(ctx)
	}

	chats, err := s.Workspaces.Sessions(context.WithoutCancel(ctx))
	if err != nil {
		s.say("could not read the chats the last run kept: %v", err)
	}
	if err := s.Workspaces.ReleaseAll(context.WithoutCancel(ctx), s.now()); err != nil {
		s.say("could not clean up after the last run: %v", err)
	}
	s.mu.Lock()
	s.cleaned = true
	engineAnswers := !s.keeping.unanswered
	s.mu.Unlock()
	s.removeLeftoverRunFiles(context.WithoutCancel(ctx))
	s.kept = map[string]LedgerEntry{}
	for _, chat := range chats {
		s.kept[chat.TaskID] = chat
	}

	limited, cancel := context.WithTimeout(ctx, s.sweepLimit())
	defer cancel()
	s.dropExpiredChats(ctx, chats)
	if engineAnswers {
		s.awaitChats(limited)
	}
	s.settleRunStates(ctx)
	if engineAnswers {
		s.awaitRemovals(limited)
	}
}

// reportLeftTasks reports, once, every task Dash still says this bench holds
// from before it started. Each is over, and is reported as failed, never run
// again, except a chat the ledger knows under the same claim: the chat is
// reported resumable, and a turn its runner was working on is only logged as
// interrupted, because Dash has no interrupted state.
func (s *Supervisor) reportLeftTasks(ctx context.Context, held []dash.HeldTask) {
	s.forgetInterrupted(ctx, held)

	for _, task := range held {
		if entry, ok := s.kept[task.TaskID]; ok && entry.ClaimID == task.ClaimID && s.knowsChat(ctx, task.TaskID) {
			s.reportInterrupted(ctx, task, entry)
		} else if s.reportHeld(ctx, task) {
			s.releaseHeldFolder(ctx, task.TaskID)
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

// removeLeftoverRunFiles deletes the run folders and flight-rules configs of runs an
// earlier daemon did not see end. No run of this daemon has started yet, so
// every one is stale. The environment's error is ignored, as the state folders
// are answered with it.
func (s *Supervisor) removeLeftoverRunFiles(ctx context.Context) {
	environment, _ := s.Env.Environment(ctx)
	err := errors.Join(removeRunFolders(hostRunFolders(environment.AgenticStateDir)), removeFlightRulesConfigs(environment.DashStateDir))
	if s.Boxing != nil {
		err = errors.Join(err, removeRunFolders(boxedRunFolders(s.Boxing.StateDir)))
	}
	if err != nil {
		s.say("could not clean up after the last run: %v", err)
	}
}

// dropExpiredChats shelves each resumable chat nobody picked up for
// resumeWindow, a boxed one beside the polling.
func (s *Supervisor) dropExpiredChats(ctx context.Context, chats []LedgerEntry) {
	for _, chat := range chats {
		switch {
		case !s.expired(chat):
		case chat.Boxed:
			s.clearBeside(ctx, chatToClear{taskID: chat.TaskID})
		default:
			s.shelveExpired(ctx, chat.TaskID)
		}
	}
}

// expired says whether nobody picked the chat up for resumeWindow. A chat in
// the running state never is, nor one already shelved.
func (s *Supervisor) expired(chat LedgerEntry) bool {
	return chat.State == sessionResumable && !chat.UpdatedAt.IsZero() &&
		s.now().Sub(chat.UpdatedAt) > resumeWindow && (!chat.Disposable || present(chat.Dir))
}

func (s *Supervisor) shelveExpired(ctx context.Context, taskID string) {
	s.say("task %s: not resumed for %s, saving its work and removing its folder", taskID, resumeWindow)
	if err := s.Workspaces.Shelve(context.WithoutCancel(ctx), taskID); err != nil {
		s.say("task %s: %v", taskID, err)
	}
}

// knowsChat says whether the workspaces still have the chat's entry. One that
// cannot be read is taken to be there, so the chat is not reported failed.
func (s *Supervisor) knowsChat(ctx context.Context, taskID string) bool {
	_, found, err := s.keptChat(ctx, taskID)
	if err != nil {
		s.say("could not read the chats the bench keeps: %v", err)
		return true
	}
	return found
}

// pruneExpiredChats runs dropExpiredChats over the chats the workspaces keep,
// while the Supervisor runs, so a daemon that is never restarted still frees
// the folders of chats nobody resumed. A boxed chat that is busy waits its turn.
func (s *Supervisor) pruneExpiredChats(ctx context.Context) {
	chats, err := s.Workspaces.Sessions(context.WithoutCancel(ctx))
	if err != nil {
		s.say("could not read the chats the bench keeps: %v", err)
		return
	}
	chats = slices.DeleteFunc(chats, func(chat LedgerEntry) bool { return !chat.Boxed && s.isRunning(chat.TaskID) })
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

// releaseHeldFolder removes the folder a held task reported failed may have
// left: a chat's, which the sweep keeps for a resume, when the claim Dash holds
// is not the one the chat was kept under or the ledger could not be read. It is
// called only once Dash has accepted the failure, so a chat Dash may still
// offer again keeps its folder. A task with no folder is not an error. A boxed
// chat's is removed beside the polling, and one whose containers are not known
// to be gone by the sweep that removes them.
func (s *Supervisor) releaseHeldFolder(ctx context.Context, taskID string) {
	if chat, found, err := s.keptChat(ctx, taskID); err == nil && found && chat.Boxed {
		s.clearBeside(ctx, chatToClear{taskID: taskID, closed: true})
		return
	}
	if s.Boxing != nil {
		if stacked, err := s.Boxing.Workspaces.Stacked(); err == nil && slices.Contains(stacked, taskID) {
			return
		}
	}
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
