package command_test

import (
	"errors"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/command"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
)

func TestUnpairRemovesTheKeyAndTheConfig(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}

	for range 2 {
		if err := b.daemon.Unpair(t.Context()); err != nil {
			t.Fatalf("Unpair() failed: %v", err)
		}
	}

	if b.keys.key != "" {
		t.Errorf("key still stored after Unpair()")
	}
	if err := b.daemon.Status(t.Context()); !errors.Is(err, command.ErrNotPaired) {
		t.Errorf("Status() after Unpair() error = %v, want %v", err, command.ErrNotPaired)
	}
}
