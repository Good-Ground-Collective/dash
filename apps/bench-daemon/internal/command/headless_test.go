package command_test

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/command"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sampling"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
)

var errNotLoaded = errors.New("exit status 113")

var errLocked = fmt.Errorf("read the bench key from the keychain: %w", keychain.ErrLocked)

type lockedBuffer struct {
	mu     sync.Mutex
	buffer bytes.Buffer
}

func (l *lockedBuffer) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.buffer.Write(p)
}

func (l *lockedBuffer) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.buffer.String()
}

type launchdBench struct {
	bench
	server       *dashtest.Server
	launchAgent  service.Launchd
	launchDaemon service.LaunchDaemon
}

func newLaunchdBench(t *testing.T, root bool) launchdBench {
	t.Helper()

	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	env := service.Environment{
		Executable: filepath.Join(b.dir, "bin", "bench-daemon"),
		Home:       b.dir,
		Username:   "bench",
		UID:        "501",
		GID:        "20",
	}
	agent := service.Launchd{Environment: env}
	daemon := service.LaunchDaemon{Environment: env, UnitDirectory: filepath.Join(b.dir, "LaunchDaemons")}
	isRoot := func() bool { return root }
	b.services.Failures = map[string]error{"launchctl print": errNotLoaded}
	b.services.Outputs = map[string]string{"launchctl managername": "Aqua\n"}
	b.daemon.Service = &service.Installer{Definition: agent, Other: daemon, Runner: b.services, Out: b.out, IsRoot: isRoot}
	b.daemon.HeadlessService = &service.Installer{
		Definition: daemon, Other: agent, Runner: b.services, Out: b.out, IsRoot: isRoot,
		Chown: func(string, int, int) error { return nil },
	}
	return launchdBench{bench: b, server: server, launchAgent: agent, launchDaemon: daemon}
}

func (l launchdBench) pair(t *testing.T) {
	t.Helper()

	if err := l.daemon.Pair(t.Context(), l.server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	l.out.Reset()
}

func TestServeWaitsForALockedKeychainAndStartsWhenItIsUnlocked(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	out := &lockedBuffer{}
	s.daemon.Out = out
	s.daemon.Timing = sampling.Timing{
		SampleInterval: 5 * time.Millisecond, ConfigPoll: 20 * time.Millisecond, InfoCheck: time.Minute,
		MinBackoff: time.Millisecond, MaxBackoff: 4 * time.Millisecond,
	}
	s.keys.failReads(errLocked)
	s.start(t)

	waitFor(t, "several reads of the locked keychain", func() bool { return s.keys.readCount() >= 5 })
	if got := strings.Count(out.String(), keychain.UnlockCommand); got != 1 {
		t.Errorf("unlock command logged %d times while locked, want once:\n%s", got, out.String())
	}
	if strings.Contains(out.String(), "Connected to") {
		t.Fatalf("Serve() connected while the keychain was locked:\n%s", out.String())
	}

	s.keys.failReads(nil)

	waitFor(t, "the connection once unlocked", func() bool { return strings.Contains(out.String(), "Connected to") })
	s.stop()
	if !strings.Contains(out.String(), "keychain is unlocked") {
		t.Errorf("output = %q, want it to say the keychain was unlocked", out.String())
	}
}

func TestServeStopsWaitingForALockedKeychainWhenToldTo(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	s.daemon.Out = &lockedBuffer{}
	s.daemon.Timing = sampling.Timing{MinBackoff: time.Millisecond, MaxBackoff: 4 * time.Millisecond}
	s.keys.failReads(errLocked)
	s.start(t)
	waitFor(t, "a read of the locked keychain", func() bool { return s.keys.readCount() >= 2 })

	s.stop()
}

func TestServeStillFailsOnOtherKeyErrors(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	broken := errors.New("keychain exploded")
	s.keys.failReads(broken)

	if err := s.daemon.Serve(t.Context()); !errors.Is(err, broken) {
		t.Errorf("Serve() error = %v, want %v", err, broken)
	}
}

func TestStatusReportsALockedKeychainWithTheUnlockCommand(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	s.keys.failReads(errLocked)
	s.out.Reset()

	err := s.daemon.Status(t.Context())

	if !errors.Is(err, keychain.ErrLocked) {
		t.Errorf("Status() error = %v, want %v", err, keychain.ErrLocked)
	}
	if got := s.out.String(); !strings.Contains(got, "locked") || !strings.Contains(got, keychain.UnlockCommand) {
		t.Errorf("Status() output = %q, want it to say the keychain is locked and how to unlock it", got)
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
			writeUnit(t, b.launchDaemon.UnitPath())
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

func TestInstallHeadlessInstallsTheDaemonAndMarksTheHooks(t *testing.T) {
	b := newLaunchdBench(t, true)
	b.pair(t)
	b.keys.failReads(errLocked)

	if err := b.daemon.Execute(t.Context(), []string{"install", "--headless"}); err != nil {
		t.Fatalf("Execute(install --headless) failed: %v", err)
	}

	if _, err := os.Stat(b.launchDaemon.UnitPath()); err != nil {
		t.Errorf("install --headless did not write the LaunchDaemon plist: %v", err)
	}
	if _, err := os.Stat(b.launchAgent.UnitPath()); err == nil {
		t.Error("install --headless wrote a LaunchAgent plist")
	}
	if !slices.Contains(b.services.Commands(), "launchctl bootstrap system "+b.launchDaemon.UnitPath()) {
		t.Errorf("commands = %q, want the daemon bootstrapped into the system domain", b.services.Commands())
	}
	if _, err := os.Stat(b.state.ServiceMarker()); err != nil {
		t.Errorf("install --headless did not write the hooks' service marker: %v", err)
	}
}

func TestInstallHeadlessWithoutRootSaysToUseSudo(t *testing.T) {
	b := newLaunchdBench(t, false)
	b.pair(t)

	err := b.daemon.Execute(t.Context(), []string{"install", "--headless"})

	if !errors.Is(err, service.ErrNeedsRoot) {
		t.Errorf("Execute(install --headless) error = %v, want %v", err, service.ErrNeedsRoot)
	}
	if _, statErr := os.Stat(b.state.ServiceMarker()); statErr == nil {
		t.Error("a refused install --headless still wrote the hooks' service marker")
	}
}

func TestInstallHeadlessRefusesAnUnpairedBench(t *testing.T) {
	b := newLaunchdBench(t, true)

	err := b.daemon.Execute(t.Context(), []string{"install", "--headless"})

	if !errors.Is(err, command.ErrNotPaired) {
		t.Errorf("Execute(install --headless) error = %v, want %v", err, command.ErrNotPaired)
	}
}

func TestInstallHeadlessOffMacIsRefused(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}

	err := b.daemon.Execute(t.Context(), []string{"install", "--headless"})

	if !errors.Is(err, service.ErrHeadlessUnsupported) {
		t.Errorf("Execute(install --headless) error = %v, want %v", err, service.ErrHeadlessUnsupported)
	}
}

func TestInstallWithoutHeadlessReplacesAnInstalledDaemon(t *testing.T) {
	b := newLaunchdBench(t, true)
	b.pair(t)
	writeUnit(t, b.launchDaemon.UnitPath())

	if err := b.daemon.Execute(t.Context(), []string{"install"}); err != nil {
		t.Fatalf("Execute(install) failed: %v", err)
	}

	if _, err := os.Stat(b.launchDaemon.UnitPath()); err == nil {
		t.Error("install left the LaunchDaemon beside the new LaunchAgent")
	}
	if _, err := os.Stat(b.launchAgent.UnitPath()); err != nil {
		t.Errorf("install did not write the LaunchAgent: %v", err)
	}
}

func TestUninstallRemovesAHeadlessDaemonItsLogsAndTheHooksMarker(t *testing.T) {
	b := newLaunchdBench(t, true)
	b.pair(t)
	if err := b.daemon.Execute(t.Context(), []string{"install", "--headless"}); err != nil {
		t.Fatalf("Execute(install --headless) failed: %v", err)
	}
	logs := filepath.Join(b.dir, "Library", "Logs", "bench-daemon")
	writeUnit(t, filepath.Join(logs, "bench-daemon.log"))

	if err := b.daemon.Execute(t.Context(), []string{"uninstall"}); err != nil {
		t.Fatalf("Execute(uninstall) failed: %v", err)
	}

	for _, path := range []string{b.launchDaemon.UnitPath(), logs, b.state.ServiceMarker()} {
		if _, err := os.Stat(path); err == nil {
			t.Errorf("uninstall left %s behind", path)
		}
	}
	if !slices.Contains(b.services.Commands(), "launchctl bootout system/com.good-ground-collective.dash.bench-daemon") {
		t.Errorf("commands = %q, want the daemon booted out of the system domain", b.services.Commands())
	}
}

func TestUninstallOfAHeadlessDaemonWithoutRootSaysToUseSudo(t *testing.T) {
	b := newLaunchdBench(t, false)
	b.pair(t)
	writeUnit(t, b.launchDaemon.UnitPath())

	err := b.daemon.Execute(t.Context(), []string{"uninstall"})

	if !errors.Is(err, service.ErrNeedsRoot) {
		t.Errorf("Execute(uninstall) error = %v, want %v", err, service.ErrNeedsRoot)
	}
	if !strings.Contains(err.Error(), "sudo") {
		t.Errorf("Execute(uninstall) error = %q, want it to say to use sudo", err)
	}
}

func TestExecuteRejectsHeadlessOutsideInstall(t *testing.T) {
	b := newBench(t, newServer(t, dashtest.Options{}))

	for _, args := range [][]string{{"uninstall", "--headless"}, {"install", "--headless", "extra"}, {"status", "--headless"}} {
		if err := b.daemon.Execute(t.Context(), args); err == nil {
			t.Errorf("Execute(%q) succeeded, want a usage error", args)
		}
	}
}

func writeUnit(t *testing.T, path string) {
	t.Helper()

	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("create %s: %v", filepath.Dir(path), err)
	}
	if err := os.WriteFile(path, []byte("unit\n"), 0o644); err != nil {
		t.Fatalf("write %s: %v", path, err)
	}
}
