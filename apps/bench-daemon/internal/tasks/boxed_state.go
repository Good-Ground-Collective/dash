package tasks

import (
	"context"
	"time"
)

const boxedRemovalEvery = time.Minute

// boxedRemoval is how removing the containers of one boxed run has gone.
type boxedRemoval struct {
	underWay bool
	tried    time.Time
	said     bool
	// ended is closed when the attempt under way is over.
	ended chan struct{}
}

// endBoxedState ends a boxed run's state once its containers are gone, since a
// container that still runs can still write to it. The removal runs on its own,
// so an engine that hangs delays no polling or claiming, and is tried at most
// once in boxedRemovalEvery. A bench that restarts tries again, as the mark is
// in the runs' ledger.
func (s *Supervisor) endBoxedState(ctx context.Context, taskID string) {
	removal, start := s.startRemoval(taskID)
	if !start {
		return
	}
	s.removals.Go(func() {
		defer close(removal.ended)
		limited, cancel := context.WithTimeout(context.WithoutCancel(ctx), stackReleaseLimit)
		defer cancel()

		if err := s.Stacks.Remove(limited, taskID); err != nil {
			s.keepBoxedState(taskID, removal, err.Error())
			return
		}
		s.endState(taskID)

		s.mu.Lock()
		delete(s.boxedRemovals, taskID)
		s.mu.Unlock()
		s.releaseCleared(ctx, []string{taskID})
	})
}

// awaitRemovals waits for the removals under way, or for ctx to end.
func (s *Supervisor) awaitRemovals(ctx context.Context) {
	s.mu.Lock()
	var underWay []chan struct{}
	for _, removal := range s.boxedRemovals {
		if removal.underWay {
			underWay = append(underWay, removal.ended)
		}
	}
	s.mu.Unlock()

	for _, ended := range underWay {
		select {
		case <-ended:
		case <-ctx.Done():
			return
		}
	}
}

// startRemoval marks a removal as under way, and says whether one is due.
func (s *Supervisor) startRemoval(taskID string) (*boxedRemoval, bool) {
	s.mu.Lock()
	if s.boxedRemovals == nil {
		s.boxedRemovals = map[string]*boxedRemoval{}
	}
	removal := s.boxedRemovals[taskID]
	if removal == nil {
		removal = &boxedRemoval{}
		s.boxedRemovals[taskID] = removal
	}
	due := !removal.underWay && (removal.tried.IsZero() || s.now().Sub(removal.tried) >= boxedRemovalEvery)
	s.mu.Unlock()

	if !due {
		return removal, false
	}
	if s.Stacks == nil {
		s.keepBoxedState(taskID, removal, "this bench has nothing to remove them with")
		return removal, false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	removal.underWay, removal.tried, removal.ended = true, s.now(), make(chan struct{})
	return removal, true
}

// keepBoxedState notes a removal that failed, and says so the first time.
func (s *Supervisor) keepBoxedState(taskID string, removal *boxedRemoval, problem string) {
	s.mu.Lock()
	said := removal.said
	removal.underWay, removal.said = false, true
	s.mu.Unlock()

	if !said {
		s.say("task %s: keeping the run's state until its containers are gone: %s", taskID, problem)
	}
}
