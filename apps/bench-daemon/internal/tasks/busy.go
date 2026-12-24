package tasks

import (
	"context"
	"sync"
	"time"
)

// Busy counts the slots running tasks hold, and lets a restart wait for them.
// The zero value is ready to use. Share one Busy through Supervisor.Busy so a
// caller outside the Supervisor can wait on its tasks.
type Busy struct {
	mu      sync.Mutex
	running int
	holds   int
	changed chan struct{}
}

// Running answers how many slots are held, which a pending restart waits to
// see reach zero.
func (b *Busy) Running() int {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.running
}

// HasRoom says whether another task may take a slot, given at most limit held
// at once. It is false while a restart waits for the running tasks to end.
func (b *Busy) HasRoom(limit int) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.holds == 0 && b.running < limit
}

// Enter takes a slot and says whether it got one, under the same rule as
// HasRoom.
func (b *Busy) Enter(limit int) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.holds > 0 || b.running >= limit {
		return false
	}
	b.running++
	return true
}

// Grow adds n slots to those a task holds after Enter, for a task that turns out
// to weigh more than one. It never refuses, since Dash has already given the
// bench the task, so the slots held may pass the limit.
func (b *Busy) Grow(n int) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.running += n
}

// Leave gives back a slot that Enter took, and wakes a restart waiting for the
// last one.
func (b *Busy) Leave() { b.LeaveN(1) }

// LeaveN gives back the n slots a task holds, as Leave does one.
func (b *Busy) LeaveN(n int) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.running -= n
	if b.changed != nil {
		close(b.changed)
		b.changed = nil
	}
}

// WaitIdle waits until no task holds a slot, for at most longest, and says whether
// that happened. While it waits no new task takes a slot, so a restart is not
// held up by tasks that start after it asked. It answers false when longest passes
// or ctx ends first.
func (b *Busy) WaitIdle(ctx context.Context, longest time.Duration) bool {
	timer := time.NewTimer(longest)
	defer timer.Stop()

	b.mu.Lock()
	b.holds++
	b.mu.Unlock()
	defer func() {
		b.mu.Lock()
		defer b.mu.Unlock()
		b.holds--
	}()

	for {
		changed, idle := b.watch()
		if idle {
			return true
		}
		select {
		case <-changed:
		case <-ctx.Done():
			return false
		case <-timer.C:
			return false
		}
	}
}

// watch answers whether no task is running, or else a channel that closes when
// one ends.
func (b *Busy) watch() (<-chan struct{}, bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.running == 0 {
		return nil, true
	}
	if b.changed == nil {
		b.changed = make(chan struct{})
	}
	return b.changed, false
}
