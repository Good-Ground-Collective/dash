package service_test

import (
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
)

func anotherAccount(daemon service.LaunchDaemon) service.LaunchDaemon {
	daemon.Username = "robin"
	daemon.UID = "502"
	return daemon
}

func TestHeadlessInstallRefusesAnotherAccountsDaemonAndChangesNothing(t *testing.T) {
	b := newHeadlessInstallation(t, true)
	writeDaemonFile(t, anotherAccount(b.daemon))
	before, err := os.ReadFile(b.daemon.UnitPath())
	if err != nil {
		t.Fatalf("read the installed plist: %v", err)
	}

	err = b.installer.Install(t.Context(), false)

	var foreign *service.ForeignServiceError
	if !errors.As(err, &foreign) || foreign.Account != "robin" {
		t.Fatalf("Install() error = %v, want a ForeignServiceError for robin", err)
	}
	if !strings.Contains(err.Error(), service.UninstallCommand) {
		t.Errorf("Install() error = %q, want it to say how to remove the service", err)
	}
	if got := b.runner.Commands(); len(got) != 0 {
		t.Errorf("commands = %q, want none", got)
	}
	after, readErr := os.ReadFile(b.daemon.UnitPath())
	if readErr != nil || string(after) != string(before) {
		t.Errorf("the other account's plist changed: %v", readErr)
	}
}

func TestHeadlessDryRunRefusesAnotherAccountsDaemon(t *testing.T) {
	b := newHeadlessInstallation(t, true)
	writeDaemonFile(t, anotherAccount(b.daemon))

	err := b.installer.Install(t.Context(), true)

	var foreign *service.ForeignServiceError
	if !errors.As(err, &foreign) {
		t.Errorf("Install(dryRun) error = %v, want a ForeignServiceError", err)
	}
}

func TestHeadlessReinstallByTheSameAccountReplacesItsDaemon(t *testing.T) {
	b := newHeadlessInstallation(t, true)
	writeDaemonFile(t, b.daemon)

	if err := b.installer.Install(t.Context(), false); err != nil {
		t.Fatalf("Install() failed: %v", err)
	}

	want := []string{printDaemon, "launchctl bootstrap system " + b.daemon.UnitPath()}
	if diff := cmp.Diff(want, b.runner.Commands()); diff != "" {
		t.Errorf("commands run differ (-want +got):\n%s", diff)
	}
}

func TestHeadlessInstallRefusesAnUnparseablePlistAndKeepsIt(t *testing.T) {
	b := newHeadlessInstallation(t, true)
	writeUnitFile(t, b.daemon.UnitPath())

	err := b.installer.Install(t.Context(), false)

	if !errors.Is(err, service.ErrUnitUnreadable) {
		t.Fatalf("Install() error = %v, want %v", err, service.ErrUnitUnreadable)
	}
	if got := b.runner.Commands(); len(got) != 0 {
		t.Errorf("commands = %q, want none", got)
	}
	if data, readErr := os.ReadFile(b.daemon.UnitPath()); readErr != nil || string(data) != "unit\n" {
		t.Errorf("the unreadable plist was overwritten: %q, %v", data, readErr)
	}
}

func TestAgentInstallDoesNotRemoveAnotherAccountsDaemon(t *testing.T) {
	b := newHeadlessInstallation(t, true)
	writeDaemonFile(t, anotherAccount(b.daemon))
	installer := b.installer
	installer.Definition, installer.Other = b.agent, b.daemon

	err := installer.Install(t.Context(), false)

	var foreign *service.ForeignServiceError
	if !errors.As(err, &foreign) {
		t.Fatalf("Install() error = %v, want a ForeignServiceError", err)
	}
	if _, statErr := os.Stat(b.daemon.UnitPath()); statErr != nil {
		t.Errorf("the other account's plist was removed: %v", statErr)
	}
}

func TestInstalledAndRunningCountOnlyThisAccountsDaemon(t *testing.T) {
	tests := []struct {
		name  string
		write func(t *testing.T, b headlessInstallation)
		want  bool
	}{
		{name: "this account's", write: func(t *testing.T, b headlessInstallation) { writeDaemonFile(t, b.daemon) }, want: true},
		{name: "another account's", write: func(t *testing.T, b headlessInstallation) { writeDaemonFile(t, anotherAccount(b.daemon)) }},
		{name: "unparseable", write: func(t *testing.T, b headlessInstallation) { writeUnitFile(t, b.daemon.UnitPath()) }},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			b := newHeadlessInstallation(t, true)
			test.write(t, b)
			b.runner.Failures = nil
			b.runner.Outputs = map[string]string{printDaemon: "{\n\tstate = running\n\tpid = 7\n}\n"}

			if got := b.installer.Installed(); got != test.want {
				t.Errorf("Installed() = %v, want %v", got, test.want)
			}
			if got := b.installer.Running(t.Context()); got != test.want {
				t.Errorf("Running() = %v, want %v", got, test.want)
			}
		})
	}
}
