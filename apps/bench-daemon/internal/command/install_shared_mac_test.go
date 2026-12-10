package command_test

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
)

func writeDaemon(t *testing.T, daemon service.LaunchDaemon) {
	t.Helper()

	plist, err := daemon.Render()
	if err != nil {
		t.Fatalf("render the LaunchDaemon: %v", err)
	}
	if err := os.MkdirAll(filepath.Dir(daemon.UnitPath()), 0o755); err != nil {
		t.Fatalf("create %s: %v", filepath.Dir(daemon.UnitPath()), err)
	}
	if err := os.WriteFile(daemon.UnitPath(), plist, 0o644); err != nil {
		t.Fatalf("write %s: %v", daemon.UnitPath(), err)
	}
}

func otherAccountsDaemon(b launchdBench) service.LaunchDaemon {
	other := b.launchDaemon
	other.Username = "robin"
	other.UID = "502"
	return other
}

func TestInstallHeadlessRefusesAnotherAccountsHeadlessService(t *testing.T) {
	b := newLaunchdBench(t, true)
	b.pair(t)
	writeDaemon(t, otherAccountsDaemon(b))

	err := b.daemon.Execute(t.Context(), []string{"install", "--headless"})

	if err == nil || !strings.Contains(err.Error(), `"robin"`) {
		t.Fatalf("Execute(install --headless) error = %v, want it to name robin", err)
	}
	if got := b.services.Commands(); len(got) != 0 {
		t.Errorf("commands = %q, want none after a refused install", got)
	}
	if _, statErr := os.Stat(b.state.ServiceMarker()); statErr == nil {
		t.Error("a refused install --headless still wrote the hooks' service marker")
	}
}

func readPlist(t *testing.T, path string) string {
	t.Helper()

	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
	return string(data)
}

func assertNoSystemCommand(t *testing.T, b launchdBench) {
	t.Helper()

	for _, issued := range b.services.Commands() {
		if strings.Contains(issued, "system/") {
			t.Errorf("ran %q, want no command on another account's LaunchDaemon", issued)
		}
	}
}

func TestInstallLeavesAnotherAccountsHeadlessServiceAlone(t *testing.T) {
	b := newLaunchdBench(t, true)
	b.pair(t)
	writeDaemon(t, otherAccountsDaemon(b))
	before := readPlist(t, b.launchDaemon.UnitPath())

	if err := b.daemon.Execute(t.Context(), []string{"install"}); err != nil {
		t.Fatalf("Execute(install) failed: %v", err)
	}

	if diff := cmp.Diff(before, readPlist(t, b.launchDaemon.UnitPath())); diff != "" {
		t.Errorf("the other account's plist changed (-want +got):\n%s", diff)
	}
	assertNoSystemCommand(t, b)
}

func TestUninstallFromAnAccountThatDoesNotOwnTheHeadlessServiceLeavesIt(t *testing.T) {
	b := newLaunchdBench(t, false)
	b.pair(t)
	writeUnit(t, b.launchAgent.UnitPath())
	writeDaemon(t, otherAccountsDaemon(b))
	before := readPlist(t, b.launchDaemon.UnitPath())

	if err := b.daemon.Execute(t.Context(), []string{"uninstall"}); err != nil {
		t.Fatalf("Execute(uninstall) failed: %v", err)
	}

	if diff := cmp.Diff(before, readPlist(t, b.launchDaemon.UnitPath())); diff != "" {
		t.Errorf("the other account's plist changed (-want +got):\n%s", diff)
	}
	assertNoSystemCommand(t, b)
}

func TestUninstallRefusesAnUnreadableHeadlessPlistAndKeepsTheMarker(t *testing.T) {
	b := newLaunchdBench(t, true)
	b.pair(t)
	writeUnit(t, b.launchDaemon.UnitPath())
	if err := b.state.MarkServiceInstalled(b.launchDaemon.UnitPath()); err != nil {
		t.Fatalf("write the service marker: %v", err)
	}

	err := b.daemon.Execute(t.Context(), []string{"uninstall"})

	if !errors.Is(err, service.ErrUnitUnreadable) {
		t.Fatalf("Execute(uninstall) error = %v, want %v", err, service.ErrUnitUnreadable)
	}
	if got := b.services.Commands(); len(got) != 0 {
		t.Errorf("commands = %q, want none", got)
	}
	if diff := cmp.Diff("unit\n", readPlist(t, b.launchDaemon.UnitPath())); diff != "" {
		t.Errorf("the unreadable plist changed (-want +got):\n%s", diff)
	}
	if _, statErr := os.Stat(b.state.ServiceMarker()); statErr != nil {
		t.Errorf("stat %s after a refused uninstall = %v, want nil", b.state.ServiceMarker(), statErr)
	}
}

func TestUninstallRemovesTheAgentAndLeavesAnUnreadableHeadlessPlist(t *testing.T) {
	b := newLaunchdBench(t, true)
	b.pair(t)
	writeUnit(t, b.launchAgent.UnitPath())
	writeUnit(t, b.launchDaemon.UnitPath())

	if err := b.daemon.Execute(t.Context(), []string{"uninstall"}); err != nil {
		t.Fatalf("Execute(uninstall) failed: %v", err)
	}

	if _, statErr := os.Stat(b.launchAgent.UnitPath()); !errors.Is(statErr, os.ErrNotExist) {
		t.Errorf("stat %s after uninstall = %v, want %v", b.launchAgent.UnitPath(), statErr, os.ErrNotExist)
	}
	if diff := cmp.Diff("unit\n", readPlist(t, b.launchDaemon.UnitPath())); diff != "" {
		t.Errorf("the unreadable plist changed (-want +got):\n%s", diff)
	}
	assertNoSystemCommand(t, b)
}
