package tasks

import (
	"context"
	"slices"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

// releaseClosedChats removes the folder and ledger entry of each resumable chat
// Dash no longer lists as open: the owner closed or cancelled it, so no message
// will resume it. Dash lists every chat of the bench that has not ended, so a
// chat it lists, whatever its state, is kept, and a Dash that lists none at all
// (nil) leaves every chat to the expiry. A chat being run is left alone. A
// folder that could not be released is tried again after pruneEvery, not at
// the next poll. A boxed chat is released beside the polling.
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
		if s.failedLately(chat.TaskID) {
			continue
		}
		if chat.Boxed {
			s.clearBeside(ctx, chatToClear{taskID: chat.TaskID, closed: true})
			continue
		}
		s.releaseClosed(ctx, chat.TaskID)
	}
}

func (s *Supervisor) failedLately(taskID string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	failed, ok := s.releaseFailed[taskID]
	return ok && s.now().Sub(failed) < pruneEvery
}

// releaseClosed removes a closed chat's folder, and notes when that failed.
func (s *Supervisor) releaseClosed(ctx context.Context, taskID string) {
	s.say("task %s: the chat was closed, saving its work and removing its folder", taskID)
	err := s.Workspaces.Release(context.WithoutCancel(ctx), taskID)
	if err != nil {
		s.say("task %s: %v", taskID, err)
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if err == nil {
		delete(s.releaseFailed, taskID)
		return
	}
	if s.releaseFailed == nil {
		s.releaseFailed = map[string]time.Time{}
	}
	s.releaseFailed[taskID] = s.now()
}
