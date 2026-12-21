package command_test

import (
	"errors"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/command"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
)

func TestInstallRefusesWhenNotPaired(t *testing.T) {
	b := newBench(t, newServer(t, dashtest.Options{}))

	err := b.daemon.Install(t.Context(), false, false)

	if !errors.Is(err, command.ErrNotPaired) {
		t.Errorf("Install() error = %v, want %v", err, command.ErrNotPaired)
	}
	if got := b.services.Commands(); len(got) != 0 {
		t.Errorf("Install() ran commands on an unpaired bench: %q", got)
	}
	if b.daemon.Service.Installed() {
		t.Error("Install() wrote the service file on an unpaired bench")
	}
	if !strings.Contains(b.out.String(), "bench-daemon pair") {
		t.Errorf("Install() output = %q, want it to say how to pair", b.out.String())
	}
}

func TestInstallAndUninstallAPairedBench(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}

	if err := b.daemon.Execute(t.Context(), []string{"install"}); err != nil {
		t.Fatalf("Execute(install) failed: %v", err)
	}
	if !b.daemon.Service.Installed() {
		t.Fatal("Execute(install) did not write the service file")
	}

	if err := b.daemon.Execute(t.Context(), []string{"uninstall"}); err != nil {
		t.Fatalf("Execute(uninstall) failed: %v", err)
	}
	if b.daemon.Service.Installed() {
		t.Error("Execute(uninstall) left the service file behind")
	}
}

func TestInstallDryRunChangesNothing(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	b.out.Reset()

	if err := b.daemon.Execute(t.Context(), []string{"install", "--dry-run"}); err != nil {
		t.Fatalf("Execute(install --dry-run) failed: %v", err)
	}

	if b.daemon.Service.Installed() || len(b.services.Commands()) != 0 {
		t.Errorf("dry run changed something: installed=%v commands=%q", b.daemon.Service.Installed(), b.services.Commands())
	}
	if !strings.Contains(b.out.String(), "Would run: loginctl enable-linger bench") {
		t.Errorf("dry run output = %q, want the planned commands", b.out.String())
	}
	if strings.Contains(b.out.String(), secretKey) {
		t.Errorf("dry run output shows the key: %q", b.out.String())
	}
}

func TestInstallWithoutAServiceManager(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	b.daemon.Service = nil

	if err := b.daemon.Install(t.Context(), false, false); !errors.Is(err, command.ErrNoServiceManager) {
		t.Errorf("Install() error = %v, want %v", err, command.ErrNoServiceManager)
	}
	if err := b.daemon.Uninstall(t.Context(), false); !errors.Is(err, command.ErrNoServiceManager) {
		t.Errorf("Uninstall() error = %v, want %v", err, command.ErrNoServiceManager)
	}
}

func TestInstallKeepsTheCauseWhenTheServiceCouldNotBeBuilt(t *testing.T) {
	errLookup := errors.New("resolve the current user: no such user")
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	b.daemon.Service = nil
	b.daemon.ServiceErr = errLookup

	err := b.daemon.Install(t.Context(), false, false)
	if !errors.Is(err, errLookup) {
		t.Errorf("Install() error = %v, want it to wrap %v", err, errLookup)
	}
	if errors.Is(err, command.ErrNoServiceManager) {
		t.Errorf("Install() error = %v, must not claim there is no service manager", err)
	}

	err = b.daemon.Uninstall(t.Context(), false)
	if !errors.Is(err, errLookup) {
		t.Errorf("Uninstall() error = %v, want it to wrap %v", err, errLookup)
	}
	if errors.Is(err, command.ErrNoServiceManager) {
		t.Errorf("Uninstall() error = %v, must not claim there is no service manager", err)
	}

	b.out.Reset()
	if err := b.daemon.Execute(t.Context(), []string{"status"}); err != nil {
		t.Fatalf("Execute(status) failed: %v", err)
	}
	if !strings.Contains(b.out.String(), errLookup.Error()) {
		t.Errorf("status output = %q, want it to show the cause", b.out.String())
	}
}
