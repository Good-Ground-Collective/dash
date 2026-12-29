package sandbox

import (
	"context"
	"slices"
	"sync"
)

// holds are the images and volumes that stacks have picked and not yet given
// up, and the ones being removed. A stack that picks one being removed waits
// for that removal alone, and a removal leaves one that is held.
type holds struct {
	mu       sync.Mutex
	held     map[string]int
	removing map[string]chan struct{}
}

// holdSet is what one stack holds.
type holdSet struct {
	holds *holds

	mu   sync.Mutex
	keys []string
}

func (h *holds) newSet() *holdSet { return &holdSet{holds: h} }

// take holds each of the keys. A nil set holds nothing. When ctx ends during the
// wait for a removal, the set keeps the keys before that one.
func (s *holdSet) take(ctx context.Context, keys ...string) error {
	if s == nil {
		return nil
	}
	for _, key := range keys {
		if err := s.holds.take(ctx, key); err != nil {
			return err
		}
		s.mu.Lock()
		s.keys = append(s.keys, key)
		s.mu.Unlock()
	}
	return nil
}

// release gives up everything the set holds. A second call does nothing.
func (s *holdSet) release() {
	if s == nil {
		return
	}
	s.mu.Lock()
	keys := s.keys
	s.keys = nil
	s.mu.Unlock()

	s.holds.giveUp(keys...)
}

// giveUp takes back one hold of each of the keys.
func (h *holds) giveUp(keys ...string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, key := range keys {
		if h.held[key]--; h.held[key] <= 0 {
			delete(h.held, key)
		}
	}
}

// take holds the key and waits out a removal of it. When ctx ends first, the
// key is not held for this caller.
func (h *holds) take(ctx context.Context, key string) error {
	h.mu.Lock()
	if h.held == nil {
		h.held = map[string]int{}
	}
	h.held[key]++
	removal := h.removing[key]
	h.mu.Unlock()

	if removal == nil {
		return nil
	}
	select {
	case <-removal:
		return nil
	case <-ctx.Done():
		h.giveUp(key)
		return ctx.Err()
	}
}

// anyHeld says whether a stack holds one of the keys.
func (h *holds) anyHeld(keys []string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return slices.ContainsFunc(keys, func(key string) bool { return h.held[key] > 0 })
}

// remove calls remove unless one of the keys is held, and says whether it did.
func (h *holds) remove(keys []string, remove func() error) (bool, error) {
	done := make(chan struct{})
	h.mu.Lock()
	for _, key := range keys {
		if h.held[key] > 0 {
			h.mu.Unlock()
			return false, nil
		}
	}
	if h.removing == nil {
		h.removing = map[string]chan struct{}{}
	}
	for _, key := range keys {
		h.removing[key] = done
	}
	h.mu.Unlock()

	defer func() {
		h.mu.Lock()
		for _, key := range keys {
			delete(h.removing, key)
		}
		h.mu.Unlock()
		close(done)
	}()
	return true, remove()
}
