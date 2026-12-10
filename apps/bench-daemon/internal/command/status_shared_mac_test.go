package command_test

import (
	"strings"
	"testing"
)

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
	if strings.Contains(got, "nothing was changed") {
		t.Errorf("Status() output = %q, want no claim about changes", got)
	}
	if lines := linesMentioning(got, "not readable"); len(lines) != 1 {
		t.Errorf("Status() output = %q, want the unreadable file on one line, got %d", got, len(lines))
	}
}

func linesMentioning(text, fragment string) []string {
	var lines []string
	for line := range strings.SplitSeq(text, "\n") {
		if strings.Contains(line, fragment) {
			lines = append(lines, line)
		}
	}
	return lines
}
