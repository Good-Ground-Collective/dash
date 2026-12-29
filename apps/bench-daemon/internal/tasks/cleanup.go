package tasks

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

const (
	defaultSweepLimit = 30 * time.Second
	defaultSweepRetry = time.Minute
	pruneLimit        = 15 * time.Minute
)

// Cleaner removes what is left on the container engine. sandbox.Builder is one.
type Cleaner interface {
	// Sweep removes the containers and networks an earlier run of this bench's
	// daemon made, and nothing this run made.
	Sweep(ctx context.Context) error
	// Prune brings what the bench keeps on disk within its limits, leaving the
	// images with the IDs keep answers when each is about to be removed.
	Prune(ctx context.Context, keep sandbox.Kept) error
}

var _ Cleaner = (*sandbox.Builder)(nil)

// housekeeping is how far the clean-up of the container engine has come. It is
// guarded by the Supervisor's mu.
type housekeeping struct {
	// swept says nothing an earlier daemon left is still to be removed, tried
	// when that was last attempted and said what the owner was last told of it.
	swept bool
	tried time.Time
	said  string
	// unanswered says the engine did not answer the last sweep within its limit.
	unanswered bool
	// underWay says a retry or a prune is running.
	underWay bool
	// pruneFrom is when the hour until the next prune started.
	pruneFrom time.Time
	// claimed are the tasks this daemon has started, and clearing those whose
	// containers or folder are being removed.
	claimed  map[string]bool
	clearing map[string]bool
}

// SweepLeftovers removes the containers and networks that an earlier run of the
// daemon left, before anything they can still write to is saved or removed. It
// asks Dash nothing and is bounded, so it can run before Dash is first asked
// anything. Run calls it too, and tries again later what could not be done.
func (s *Supervisor) SweepLeftovers(ctx context.Context) {
	if s.Boxing == nil || s.Stacks == nil {
		return
	}
	limited, cancel := context.WithTimeout(ctx, s.sweepLimit())
	defer cancel()

	var sweepErr error
	var engine sync.WaitGroup
	if s.Boxing.Cleaner != nil {
		engine.Go(func() { sweepErr = s.Boxing.Cleaner.Sweep(limited) })
	}
	cleared, busy, stackErr := s.removeLeftoverStacks(limited)
	engine.Wait()

	var problem string
	left := errors.Join(sweepErr, stackErr)
	if left != nil {
		problem = left.Error()
	}
	unanswered := errors.Is(left, context.DeadlineExceeded)
	s.mu.Lock()
	said := s.keeping.said
	s.keeping.tried, s.keeping.swept, s.keeping.said = s.now(), problem == "" && !busy, problem
	s.keeping.unanswered = unanswered
	s.mu.Unlock()
	if problem != "" && problem != said && ctx.Err() == nil {
		s.say("could not remove what the last run left, trying again later: %s", problem)
	}
	s.releaseCleared(ctx, cleared)
}

// removeLeftoverStacks removes the containers and networks of the tasks the
// ledger names that this daemon has not started, and answers those it did.
// Some were made before benches marked what is theirs, so only the ledger can
// tell. busy says some were left because something else is clearing them.
func (s *Supervisor) removeLeftoverStacks(ctx context.Context) (cleared []string, busy bool, err error) {
	tasks, err := s.Boxing.Workspaces.Stacked()
	if err != nil {
		return nil, false, fmt.Errorf("read which tasks may have containers left: %w", err)
	}

	var mu sync.Mutex
	failures := make([]error, len(tasks))
	var removals sync.WaitGroup
	for i, taskID := range tasks {
		if s.startedHere(taskID) {
			continue
		}
		if !s.holdForClearing(taskID) {
			busy = true
			continue
		}
		removals.Go(func() {
			defer s.doneClearing(taskID)
			err := s.Stacks.Remove(ctx, taskID)

			if err != nil {
				failures[i] = fmt.Errorf("task %s: %w", taskID, err)
				return
			}
			mu.Lock()
			defer mu.Unlock()
			cleared = append(cleared, taskID)
		})
	}
	removals.Wait()
	return cleared, busy, errors.Join(failures...)
}

// releaseCleared removes the folders that stayed only because the containers of
// their task could not be removed, once the startup clean-up has had its turn.
// A chat keeps its folder.
func (s *Supervisor) releaseCleared(ctx context.Context, cleared []string) {
	s.mu.Lock()
	cleaned := s.cleaned
	s.mu.Unlock()
	if !cleaned || len(cleared) == 0 {
		return
	}
	chats, err := s.Workspaces.Sessions(context.WithoutCancel(ctx))
	if err != nil {
		s.say("could not read the chats the bench keeps: %v", err)
		return
	}
	for _, taskID := range cleared {
		if slices.ContainsFunc(chats, func(chat LedgerEntry) bool { return chat.TaskID == taskID }) || s.startedHere(taskID) || !s.holdForClearing(taskID) {
			continue
		}
		if err := s.Workspaces.Release(context.WithoutCancel(ctx), taskID); err != nil {
			s.say("task %s: %v", taskID, err)
		}
		s.doneClearing(taskID)
	}
}

// startedHere says whether this daemon has claimed the task, so that nothing of
// it is what an earlier one left.
func (s *Supervisor) startedHere(taskID string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.keeping.claimed[taskID]
}

// holdForClearing keeps the task from being claimed while what is left of it is
// removed, and refuses one that is being run or cleared.
func (s *Supervisor) holdForClearing(taskID string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.isBusy(taskID) {
		return false
	}
	s.hold(taskID)
	return true
}

// hold notes the task as being cleared, for a caller that holds mu.
func (s *Supervisor) hold(taskID string) {
	if s.keeping.clearing == nil {
		s.keeping.clearing = map[string]bool{}
	}
	s.keeping.clearing[taskID] = true
}

func (s *Supervisor) doneClearing(taskID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.keeping.clearing, taskID)
}

// tidy starts, beside the polling, whatever clean-up is due: another try at
// what an earlier daemon left, and once in pruneEvery the pruning of what the
// bench keeps on disk. One runs at a time.
func (s *Supervisor) tidy(ctx context.Context, running *sync.WaitGroup) {
	if s.Boxing == nil || s.Boxing.Cleaner == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.keeping.underWay {
		return
	}
	now := s.now()
	if s.keeping.pruneFrom.IsZero() {
		s.keeping.pruneFrom = now
	}
	retry := !s.keeping.swept && now.Sub(s.keeping.tried) >= s.sweepRetry()
	prune := now.Sub(s.keeping.pruneFrom) >= pruneEvery
	if !retry && !prune {
		return
	}
	s.keeping.underWay = true
	if prune {
		s.keeping.pruneFrom = now
	}

	running.Go(func() {
		defer func() {
			s.mu.Lock()
			defer s.mu.Unlock()
			s.keeping.underWay = false
		}()
		if retry {
			s.SweepLeftovers(ctx)
		}
		if prune {
			s.pruneDisk(ctx)
		}
	})
}

// pruneDisk prunes what the bench keeps on disk, leaving the image each chat
// last ran in. Chats that cannot be read leave every image.
func (s *Supervisor) pruneDisk(ctx context.Context) {
	limited, cancel := context.WithTimeout(ctx, pruneLimit)
	defer cancel()
	if err := s.Boxing.Cleaner.Prune(limited, s.imagesChatsRanIn); err != nil && ctx.Err() == nil {
		s.say("could not prune what tasks left on disk: %v", err)
	}
}

func (s *Supervisor) imagesChatsRanIn(ctx context.Context) ([]string, error) {
	chats, err := s.Workspaces.Sessions(ctx)
	if err != nil {
		return nil, fmt.Errorf("read the chats the bench keeps: %w", err)
	}
	var images []string
	for _, chat := range chats {
		if chat.RanImage != "" {
			images = append(images, chat.RanImage)
		}
	}
	return images, nil
}
