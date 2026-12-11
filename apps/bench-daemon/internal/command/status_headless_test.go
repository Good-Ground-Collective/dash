package command_test

import (
	"errors"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/command"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
)

func TestStatusReportsALockedKeychainWithTheUnlockCommand(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	s.keys.failReads(errLocked)
	s.out.Reset()

	err := s.daemon.Status(t.Context())

	if !errors.Is(err, keychain.ErrLocked) {
		t.Errorf("Status() error = %v, want %v", err, keychain.ErrLocked)
	}
	if err == nil || !strings.Contains(err.Error(), keychain.UnlockCommand) {
		t.Errorf("Status() error = %v, want it to name %q", err, keychain.UnlockCommand)
	}
	if got := s.out.String(); strings.Contains(got, keychain.UnlockCommand) {
		t.Errorf("Status() output = %q, want the unlock command only in the returned error", got)
	}
}

func TestStatusNamesTheHeadlessModeAndWhetherItRuns(t *testing.T) {
	tests := []struct {
		name        string
		print       string
		wantRunning bool
	}{
		{name: "running", print: "{\n\tstate = running\n\tpid = 412\n}\n", wantRunning: true},
		{name: "loaded but not running", print: "{\n\tstate = not running\n}\n"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			b := newLaunchdBench(t, true)
			b.pair(t)
			writeDaemon(t, b.launchDaemon)
			b.services.Failures = nil
			b.services.Outputs = map[string]string{"launchctl print system/": test.print}

			err := b.daemon.Status(t.Context())

			got := b.out.String()
			if !strings.Contains(got, "(headless mode)") {
				t.Errorf("Status() output = %q, want it to name the headless mode", got)
			}
			if test.wantRunning {
				if err != nil || !strings.Contains(got, "The service is running.") {
					t.Errorf("Status() = %v, output = %q, want success and a running service", err, got)
				}
				return
			}
			if !errors.Is(err, command.ErrServiceNotRunning) {
				t.Errorf("Status() error = %v, want %v", err, command.ErrServiceNotRunning)
			}
			if !strings.Contains(got, "`sudo bench-daemon install --headless`") {
				t.Errorf("Status() output = %q, want it to name `sudo bench-daemon install --headless`", got)
			}
		})
	}
}

func TestStatusNamesTheAgentMode(t *testing.T) {
	b := newLaunchdBench(t, false)
	b.pair(t)
	writeUnit(t, b.launchAgent.UnitPath())
	b.services.Failures = nil
	b.services.Outputs = map[string]string{"launchctl print gui/": "{\n\tstate = running\n\tpid = 412\n}\n"}

	if err := b.daemon.Status(t.Context()); err != nil {
		t.Fatalf("Status() failed: %v", err)
	}

	if got := b.out.String(); !strings.Contains(got, "(agent mode)") {
		t.Errorf("Status() output = %q, want it to name the agent mode", got)
	}
}

func TestStatusOfAnAgentThatIsNotRunningKeepsTheInstallHint(t *testing.T) {
	b := newLaunchdBench(t, false)
	b.pair(t)
	writeUnit(t, b.launchAgent.UnitPath())
	b.services.Failures = nil
	b.services.Outputs = map[string]string{"launchctl print gui/": "{\n\tstate = not running\n}\n"}

	err := b.daemon.Status(t.Context())

	if !errors.Is(err, command.ErrServiceNotRunning) {
		t.Fatalf("Status() error = %v, want %v", err, command.ErrServiceNotRunning)
	}
	got := b.out.String()
	if !strings.Contains(got, "Run `bench-daemon install` to start it") || strings.Contains(got, "sudo") {
		t.Errorf("Status() output = %q, want the plain `bench-daemon install` hint", got)
	}
}

func TestStatusSaysAnInstalledServiceUpdatesItselfInEitherMode(t *testing.T) {
	tests := []struct {
		name    string
		install func(t *testing.T, b launchdBench)
	}{
		{name: "headless", install: func(t *testing.T, b launchdBench) { writeDaemon(t, b.launchDaemon) }},
		{name: "agent", install: func(t *testing.T, b launchdBench) { writeUnit(t, b.launchAgent.UnitPath()) }},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			b := newLaunchdBench(t, false)
			updating, _ := newUpdatingBench(t, "0.1.0")
			b.daemon.Updater = updating.daemon.Updater
			b.pair(t)
			test.install(t, b)
			b.services.Failures = nil
			b.services.Outputs = map[string]string{"launchctl print": "{\n\tstate = running\n\tpid = 412\n}\n"}

			if err := b.daemon.Status(t.Context()); err != nil {
				t.Fatalf("Status() failed: %v", err)
			}

			want := "The installed service checks for a newer release about every hour."
			if got := b.out.String(); !strings.Contains(got, want) {
				t.Errorf("Status() output = %q, want %q", got, want)
			}
		})
	}
}

func TestStatusSaysOnlyAnInstalledServiceUpdatesItselfWhenNothingIsInstalled(t *testing.T) {
	b := newLaunchdBench(t, false)
	updating, _ := newUpdatingBench(t, "0.1.0")
	b.daemon.Updater = updating.daemon.Updater
	b.pair(t)

	_ = b.daemon.Status(t.Context())

	got := b.out.String()
	want := "Only an installed service updates itself; run `bench-daemon update` to update this binary."
	if !strings.Contains(got, want) {
		t.Errorf("Status() output = %q, want %q", got, want)
	}
	if unwanted := "checks for a newer release about every hour"; strings.Contains(got, unwanted) {
		t.Errorf("Status() output = %q, want no %q", got, unwanted)
	}
}
