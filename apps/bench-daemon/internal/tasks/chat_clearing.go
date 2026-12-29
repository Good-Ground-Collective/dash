package tasks

import (
	"context"
	"slices"
)

// chatToClear is a boxed chat whose work is to be saved and its folder removed:
// one Dash has closed, or else one nobody picked up for resumeWindow.
type chatToClear struct {
	taskID string
	closed bool
}

// chatClearing is the boxed chats waiting for their turn to be cleared. It is
// guarded by the Supervisor's mu.
type chatClearing struct {
	waiting []chatToClear
	// ended is closed when the clearing under way is over, and nil while none
	// is.
	ended chan struct{}
}

// clearBeside has the chat cleared beside the polling, one chat at a time.
// Saving a boxed chat needs the container engine, which may answer late or
// never, so nothing that asks Dash for work may wait for it.
func (s *Supervisor) clearBeside(ctx context.Context, chat chatToClear) {
	s.mu.Lock()
	if !slices.ContainsFunc(s.chats.waiting, func(held chatToClear) bool { return held.taskID == chat.taskID }) {
		s.chats.waiting = append(s.chats.waiting, chat)
	}
	s.mu.Unlock()
	s.clearWaiting(ctx)
}

// clearWaiting starts clearing the chats that wait, unless that is under way.
// Those that are busy wait for the next time it is called.
func (s *Supervisor) clearWaiting(ctx context.Context) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.chats.waiting) == 0 || s.chats.ended != nil {
		return
	}
	ended := make(chan struct{})
	s.chats.ended = ended
	s.removals.Go(func() {
		defer close(ended)
		for {
			next, found := s.nextToClear(ctx)
			if !found {
				return
			}
			s.clearChat(ctx, next)
		}
	})
}

// nextToClear takes the first waiting chat that is not busy and holds it for
// clearing. It answers none once ctx has ended.
func (s *Supervisor) nextToClear(ctx context.Context) (chatToClear, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	at := slices.IndexFunc(s.chats.waiting, func(chat chatToClear) bool { return !s.isBusy(chat.taskID) })
	if at < 0 || ctx.Err() != nil {
		s.chats.ended = nil
		return chatToClear{}, false
	}
	next := s.chats.waiting[at]
	s.chats.waiting = slices.Delete(s.chats.waiting, at, at+1)
	s.hold(next.taskID)
	return next, true
}

// clearChat clears a chat that is held for it, unless it was resumed since it
// was queued.
func (s *Supervisor) clearChat(ctx context.Context, next chatToClear) {
	defer s.doneClearing(next.taskID)

	chat, found, err := s.keptChat(ctx, next.taskID)
	switch {
	case err != nil:
		s.say("could not read the chats the bench keeps: %v", err)
	case !found || chat.State != sessionResumable:
	case next.closed:
		s.releaseClosed(ctx, next.taskID)
	case s.expired(chat):
		s.shelveExpired(ctx, next.taskID)
	}
}

func (s *Supervisor) keptChat(ctx context.Context, taskID string) (chat LedgerEntry, found bool, err error) {
	chats, err := s.Workspaces.Sessions(context.WithoutCancel(ctx))
	if err != nil {
		return LedgerEntry{}, false, err
	}
	at := slices.IndexFunc(chats, func(chat LedgerEntry) bool { return chat.TaskID == taskID })
	if at < 0 {
		return LedgerEntry{}, false, nil
	}
	return chats[at], true, nil
}

// awaitChats waits for the clearing under way, or for ctx to end.
func (s *Supervisor) awaitChats(ctx context.Context) {
	s.mu.Lock()
	ended := s.chats.ended
	s.mu.Unlock()
	if ended == nil {
		return
	}
	select {
	case <-ended:
	case <-ctx.Done():
	}
}
