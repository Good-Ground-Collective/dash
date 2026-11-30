package command_test

import (
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
)

func TestServeConnectsWithThePairedKey(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	b.out.Reset()

	if err := b.daemon.Serve(t.Context()); err != nil {
		t.Fatalf("Serve() failed: %v", err)
	}

	if got := b.out.String(); !strings.Contains(got, "watching 2 processes, sampling every 30 seconds") {
		t.Errorf("Serve() output = %q, want the config Dash sent", got)
	}
}
