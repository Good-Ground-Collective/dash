package command_test

import (
	"errors"
	"strings"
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

func TestExecuteRejectsHeadlessOutsideInstall(t *testing.T) {
	b := newBench(t, newServer(t, dashtest.Options{}))

	for _, args := range [][]string{{"uninstall", "--headless"}, {"install", "--headless", "extra"}, {"status", "--headless"}} {
		if err := b.daemon.Execute(t.Context(), args); err == nil {
			t.Errorf("Execute(%q) succeeded, want a usage error", args)
		}
	}
	if !strings.Contains(command.ErrUsage.Error(), "install [--headless] [--dry-run]") ||
		!strings.Contains(command.ErrUsage.Error(), "uninstall [--dry-run]") {
		t.Errorf("ErrUsage = %q, want --headless listed for install only", command.ErrUsage)
	}
}
