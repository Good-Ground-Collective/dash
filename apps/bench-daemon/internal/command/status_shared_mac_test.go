package command_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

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

func TestStatusDescribesTheAgentAndMentionsAnotherAccountsHeadlessService(t *testing.T) {
	b := newLaunchdBench(t, false)
	b.pair(t)
	writeUnit(t, b.launchAgent.UnitPath())
	writeDaemon(t, otherAccountsDaemon(b))
	b.services.Failures = nil
	b.services.Outputs = map[string]string{
		"launchctl print gui/":    "{\n\tstate = running\n\tpid = 412\n}\n",
		"launchctl print system/": "{\n\tstate = running\n\tpid = 99\n}\n",
	}

	if err := b.daemon.Status(t.Context()); err != nil {
		t.Fatalf("Status() failed: %v", err)
	}

	got := b.out.String()
	if !strings.Contains(got, "Service installed at "+b.launchAgent.UnitPath()+" (agent mode)") {
		t.Errorf("Status() output = %q, want this account's LaunchAgent described", got)
	}
	if strings.Contains(got, "headless mode") {
		t.Errorf("Status() output = %q, want another account's LaunchDaemon not described as this account's", got)
	}
	if lines := linesMentioning(got, `"robin"`); len(lines) != 1 {
		t.Errorf("Status() output = %q, want one line naming the other account, got %d", got, len(lines))
	}
	for _, issued := range b.services.Commands() {
		if strings.Contains(issued, "system/") {
			t.Errorf("Status() ran %q, want no query of another account's LaunchDaemon", issued)
		}
	}
}

func TestStatusWithOnlyAnotherAccountsHeadlessServiceIsNotInstalled(t *testing.T) {
	b := newLaunchdBench(t, false)
	b.pair(t)
	writeDaemon(t, otherAccountsDaemon(b))

	if err := b.daemon.Status(t.Context()); err != nil {
		t.Fatalf("Status() failed: %v", err)
	}

	got := b.out.String()
	if !strings.Contains(got, "Service not installed.") || !strings.Contains(got, `"robin"`) {
		t.Errorf("Status() output = %q, want no service installed and the other account named", got)
	}
}

func TestStatusReportsAnUnreadableHeadlessServiceFileWithoutClaimingIt(t *testing.T) {
	b := newLaunchdBench(t, false)
	b.pair(t)
	writeUnit(t, b.launchDaemon.UnitPath())

	if err := b.daemon.Status(t.Context()); err != nil {
		t.Fatalf("Status() failed: %v", err)
	}

	got := b.out.String()
	if strings.Contains(got, "headless mode") || !strings.Contains(got, "not readable") {
		t.Errorf("Status() output = %q, want the unreadable file reported and not claimed", got)
	}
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

func linesMentioning(text, fragment string) []string {
	var lines []string
	for _, line := range strings.Split(text, "\n") {
		if strings.Contains(line, fragment) {
			lines = append(lines, line)
		}
	}
	return lines
}
