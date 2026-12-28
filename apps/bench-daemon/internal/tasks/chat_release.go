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
// the next poll.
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
		if failed, ok := s.releaseFailed[chat.TaskID]; ok && s.now().Sub(failed) < pruneEvery {
			continue
		}
		s.say("task %s: the chat was closed, saving its work and removing its folder", chat.TaskID)
		if err := s.Workspaces.Release(context.WithoutCancel(ctx), chat.TaskID); err != nil {
			s.say("task %s: %v", chat.TaskID, err)
			if s.releaseFailed == nil {
				s.releaseFailed = map[string]time.Time{}
			}
			s.releaseFailed[chat.TaskID] = s.now()
			continue
		}
		delete(s.releaseFailed, chat.TaskID)
	}
}
