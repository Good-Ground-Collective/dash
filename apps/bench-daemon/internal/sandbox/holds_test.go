package sandbox

import (
	"context"
	"errors"
	"runtime"
	"testing"
	"time"
)

func TestACancelledTakeGivesUpItsOwnHoldAlone(t *testing.T) {
	var kept holds
	removing, release, removed := make(chan struct{}), make(chan struct{}), make(chan struct{})
	go func() {
		defer close(removed)
		_, _ = kept.remove([]string{"store"}, func() error {
			close(removing)
			<-release
			return nil
		})
	}()
	within(t, removing)
	waited := make(chan error)
	staying := kept.newSet()
	go func() { waited <- staying.take(t.Context(), "store") }()
	for deadline := time.Now().Add(stuckAfter); !kept.anyHeld([]string{"store"}); runtime.Gosched() {
		if time.Now().After(deadline) {
			t.Fatal("the key was never held")
		}
	}
	ended, cancel := context.WithCancel(t.Context())
	cancel()

	gaveUp := make(chan error, 1)
	go func() { gaveUp <- kept.newSet().take(ended, "store") }()

	if err := within(t, gaveUp); !errors.Is(err, context.Canceled) {
		t.Errorf("take() with an ended context = %v, want context.Canceled", err)
	}
	close(release)
	within(t, removed)
	if err := within(t, waited); err != nil || !kept.anyHeld([]string{"store"}) {
		t.Errorf("the other take() = %v, held: %v, want it held", err, kept.anyHeld([]string{"store"}))
	}
	staying.release()
	if kept.anyHeld([]string{"store"}) {
		t.Error("the key is still held once its holder gave it up")
	}
}

const stuckAfter = 5 * time.Second

// within receives from ch, and fails the test when nothing comes.
func within[T any](t *testing.T, ch <-chan T) T {
	t.Helper()

	select {
	case got := <-ch:
		return got
	case <-time.After(stuckAfter):
		t.Fatalf("still waiting after %s", stuckAfter)
		panic("unreachable")
	}
}
