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
	if readErr != nil {
		t.Fatalf("read the installed plist again: %v", readErr)
	}
	if diff := cmp.Diff(string(before), string(after)); diff != "" {
		t.Errorf("the other account's plist changed (-want +got):\n%s", diff)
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
	data, readErr := os.ReadFile(b.daemon.UnitPath())
	if readErr != nil {
		t.Fatalf("read the plist: %v", readErr)
	}
	if diff := cmp.Diff("unit\n", string(data)); diff != "" {
		t.Errorf("the unreadable plist was overwritten (-want +got):\n%s", diff)
	}
}

func TestAgentInstallLeavesAnotherAccountsDaemonAloneAndSucceeds(t *testing.T) {
	b := newHeadlessInstallation(t, true)
	writeDaemonFile(t, anotherAccount(b.daemon))
	before, err := os.ReadFile(b.daemon.UnitPath())
	if err != nil {
		t.Fatalf("read the installed plist: %v", err)
	}
	installer := b.installer
	installer.Definition, installer.Other = b.agent, b.daemon

	if err := installer.Install(t.Context(), false); err != nil {
		t.Fatalf("Install() failed: %v", err)
	}

	after, err := os.ReadFile(b.daemon.UnitPath())
	if err != nil {
		t.Fatalf("read the installed plist again: %v", err)
	}
	if diff := cmp.Diff(string(before), string(after)); diff != "" {
		t.Errorf("the other account's plist changed (-want +got):\n%s", diff)
	}
	for _, issued := range b.runner.Commands() {
		if strings.Contains(issued, "system/") {
			t.Errorf("Install() ran %q, want no command on another account's daemon", issued)
		}
	}
	if _, err := os.Stat(b.agent.UnitPath()); err != nil {
		t.Errorf("Install() did not write the agent: %v", err)
	}
	if got := strings.Count(b.out.String(), `"robin"`); got != 1 {
		t.Errorf("output = %q, want one line naming robin, got %d mentions", b.out.String(), got)
	}
}

func TestAgentInstallStopsAtAnUnreadableDaemonPlist(t *testing.T) {
	b := newHeadlessInstallation(t, true)
	writeUnitFile(t, b.daemon.UnitPath())
	installer := b.installer
	installer.Definition, installer.Other = b.agent, b.daemon

	err := installer.Install(t.Context(), false)

	if !errors.Is(err, service.ErrUnitUnreadable) {
		t.Fatalf("Install() error = %v, want %v", err, service.ErrUnitUnreadable)
	}
	if _, statErr := os.Stat(b.agent.UnitPath()); statErr == nil {
		t.Error("Install() wrote the agent despite the unreadable plist")
	}
}

func TestUnreadablePlistErrorGivesFactsAndTheRemovalAdviceThatWorks(t *testing.T) {
	b := newHeadlessInstallation(t, true)
	writeUnitFile(t, b.daemon.UnitPath())

	conflict := b.daemon.Conflict()
	installErr := b.installer.Install(t.Context(), false)

	if conflict == nil || strings.Contains(conflict.Error(), "uninstall") || strings.Contains(conflict.Error(), "nothing was changed") {
		t.Errorf("Conflict() = %v, want facts only", conflict)
	}
	want := "`sudo " + bootoutDaemon + "` and `sudo rm " + b.daemon.UnitPath() + "`"
	if installErr == nil || !strings.Contains(installErr.Error(), want) {
		t.Errorf("Install() error = %v, want it to contain %q", installErr, want)
	}
	if installErr != nil {
		check := "sudo plutil -p " + b.daemon.UnitPath()
		checkAt, bootoutAt, rmAt := strings.Index(installErr.Error(), check), strings.Index(installErr.Error(), "`sudo "+bootoutDaemon), strings.Index(installErr.Error(), "`sudo rm ")
		if checkAt < 0 || checkAt > bootoutAt || checkAt > rmAt {
			t.Errorf("Install() error = %q, want %q before the bootout and rm commands", installErr, check)
		}
	}
	if installErr != nil && strings.Contains(installErr.Error(), service.UninstallCommand) {
		t.Errorf("Install() error = %q, want no advice to run %s", installErr, service.UninstallCommand)
	}
}

func TestHeadlessUninstallRefusesAnUnreadablePlistAndKeepsIt(t *testing.T) {
	b := newHeadlessInstallation(t, true)
	writeUnitFile(t, b.daemon.UnitPath())

	err := b.installer.Uninstall(t.Context(), false)

	if !errors.Is(err, service.ErrUnitUnreadable) {
		t.Fatalf("Uninstall() error = %v, want %v", err, service.ErrUnitUnreadable)
	}
	if got := b.runner.Commands(); len(got) != 0 {
		t.Errorf("commands = %q, want none", got)
	}
	data, readErr := os.ReadFile(b.daemon.UnitPath())
	if readErr != nil {
		t.Fatalf("read the plist: %v", readErr)
	}
	if diff := cmp.Diff("unit\n", string(data)); diff != "" {
		t.Errorf("the unreadable plist was changed (-want +got):\n%s", diff)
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
