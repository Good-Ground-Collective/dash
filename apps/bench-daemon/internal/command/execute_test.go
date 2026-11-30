package command_test

import (
	"errors"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/command"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
)

func TestExecuteRunsTheNamedSubcommand(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)

	if err := b.daemon.Execute(t.Context(), []string{"pair", "--api-url", server.URL}); err != nil {
		t.Fatalf("Execute(pair) failed: %v", err)
	}
	if err := b.daemon.Execute(t.Context(), []string{"status"}); err != nil {
		t.Errorf("Execute(status) failed: %v", err)
	}
	if err := b.daemon.Execute(t.Context(), []string{"unpair"}); err != nil {
		t.Errorf("Execute(unpair) failed: %v", err)
	}
}

func TestExecuteRejectsUnknownUsage(t *testing.T) {
	b := newBench(t, newServer(t, dashtest.Options{}))

	for _, args := range [][]string{nil, {"status", "extra"}, {"pair", "extra"}, {"install", "extra"}, {"uninstall", "--dry-run", "extra"}} {
		if err := b.daemon.Execute(t.Context(), args); !errors.Is(err, command.ErrUsage) {
			t.Errorf("Execute(%q) error = %v, want %v", args, err, command.ErrUsage)
		}
	}
}
