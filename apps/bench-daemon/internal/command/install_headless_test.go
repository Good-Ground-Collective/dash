package command_test

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/command"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain/toolchaintest"
)

var errNotLoaded = errors.New("exit status 113")

type chownCall struct {
	path     string
	uid, gid int
}

type chownRecorder struct {
	calls []chownCall
	err   error
}

func (c *chownRecorder) chown(path string, uid, gid int) error {
	c.calls = append(c.calls, chownCall{path, uid, gid})
	return c.err
}

func (c *chownRecorder) paths() []string {
	paths := make([]string, len(c.calls))
	for n, call := range c.calls {
		paths[n] = call.path
	}
	return paths
}

type launchdBench struct {
	bench
	server       *dashtest.Server
	chowns       *chownRecorder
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
	chowns := &chownRecorder{}
	b.services.Failures = map[string]error{"launchctl print": errNotLoaded}
	b.services.Outputs = map[string]string{"launchctl managername": "Aqua\n"}
	b.daemon.Service = &service.Installer{Definition: agent, Other: daemon, Runner: b.services, Out: b.out, IsRoot: isRoot, Chown: chowns.chown}
	b.daemon.HeadlessService = &service.Installer{
		Definition: daemon, Other: agent, Runner: b.services, Out: b.out, IsRoot: isRoot,
		Chown: chowns.chown,
	}
	return launchdBench{bench: b, server: server, chowns: chowns, launchAgent: agent, launchDaemon: daemon}
}

func (l launchdBench) pair(t *testing.T) {
	t.Helper()

	if err := l.daemon.Pair(t.Context(), l.server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	l.out.Reset()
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
	if !strings.Contains(err.Error(), "`sudo bench-daemon install --headless`") {
		t.Errorf("Execute(install --headless) error = %q, want it to name `sudo bench-daemon install --headless`", err)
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
	writeDaemon(t, b.launchDaemon)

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

func TestInstallAsRootOverAHeadlessDaemonChecksOnlyTheSavedPairing(t *testing.T) {
	b := newLaunchdBench(t, true)
	b.pair(t)
	writeDaemon(t, b.launchDaemon)
	b.keys.failReads(errLocked)
	reads := b.keys.readCount()

	if err := b.daemon.Execute(t.Context(), []string{"install"}); err != nil {
		t.Fatalf("Execute(install) under sudo failed: %v", err)
	}

	if got := b.keys.readCount(); got != reads {
		t.Errorf("install under sudo read the keychain %d times, want none", got-reads)
	}
}

func TestInstallAsRootOverAHeadlessDaemonRefusesAnUnpairedBench(t *testing.T) {
	b := newLaunchdBench(t, true)
	writeDaemon(t, b.launchDaemon)

	err := b.daemon.Execute(t.Context(), []string{"install"})

	if !errors.Is(err, command.ErrNotPaired) {
		t.Errorf("Execute(install) error = %v, want %v", err, command.ErrNotPaired)
	}
	if _, statErr := os.Stat(b.launchDaemon.UnitPath()); statErr != nil {
		t.Errorf("a refused install removed the LaunchDaemon: %v", statErr)
	}
}

func TestInstallAsRootOverAHeadlessDaemonHandsEveryWrittenPathToTheUser(t *testing.T) {
	b := newLaunchdBench(t, true)
	b.pair(t)
	writeDaemon(t, b.launchDaemon)
	logs := filepath.Join(b.dir, "Library", "Logs", "bench-daemon")
	logFile := filepath.Join(logs, "bench-daemon.log")
	writeUnit(t, logFile)

	if err := b.daemon.Execute(t.Context(), []string{"install"}); err != nil {
		t.Fatalf("Execute(install) under sudo failed: %v", err)
	}

	for _, want := range []string{b.launchAgent.UnitPath(), filepath.Dir(b.launchAgent.UnitPath()), logs, logFile, b.state.ServiceMarker()} {
		if !slices.Contains(b.chowns.paths(), want) {
			t.Errorf("chowned %q, want %s handed to the user", b.chowns.paths(), want)
		}
	}
	for _, call := range b.chowns.calls {
		if call.uid != 501 || call.gid != 20 {
			t.Errorf("chown %s to %d:%d, want 501:20", call.path, call.uid, call.gid)
		}
	}
}

func TestInstallWithoutRootHandsNothingToAnyone(t *testing.T) {
	b := newLaunchdBench(t, false)
	b.pair(t)

	if err := b.daemon.Execute(t.Context(), []string{"install"}); err != nil {
		t.Fatalf("Execute(install) failed: %v", err)
	}

	if len(b.chowns.calls) != 0 {
		t.Errorf("an install without sudo chowned %q, want nothing", b.chowns.paths())
	}
}

func TestInstallWithoutRootOverAHeadlessDaemonSaysToUseSudoForAgentMode(t *testing.T) {
	b := newLaunchdBench(t, false)
	b.pair(t)
	writeDaemon(t, b.launchDaemon)

	err := b.daemon.Execute(t.Context(), []string{"install"})

	if !errors.Is(err, service.ErrNeedsRoot) {
		t.Fatalf("Execute(install) error = %v, want %v", err, service.ErrNeedsRoot)
	}
	if !strings.Contains(err.Error(), "`sudo bench-daemon install`") || strings.Contains(err.Error(), "--headless") {
		t.Errorf("Execute(install) error = %q, want it to name `sudo bench-daemon install` without --headless", err)
	}
}

func TestInstallHandsTheHooksStateDirectoriesItCreatedToTheUser(t *testing.T) {
	for _, mode := range []struct {
		name string
		args []string
	}{
		{"headless", []string{"install", "--headless"}},
		{"agent", []string{"install"}},
	} {
		t.Run(mode.name, func(t *testing.T) {
			b := newLaunchdBench(t, true)
			b.pair(t)
			parent := filepath.Join(b.dir, "home", ".local", "state")
			b.daemon.HooksState = heartbeats.Dir{Root: filepath.Join(parent, "dash")}

			if err := b.daemon.Execute(t.Context(), mode.args); err != nil {
				t.Fatalf("Execute(%q) failed: %v", mode.args, err)
			}

			for _, want := range []string{
				filepath.Join(b.dir, "home"), filepath.Dir(parent), parent,
				b.daemon.HooksState.Root, b.daemon.HooksState.ServiceMarker(),
			} {
				if !slices.ContainsFunc(b.chowns.calls, func(call chownCall) bool { return call.path == want && call.uid == 501 }) {
					t.Errorf("chowned %q, want %s handed to uid 501", b.chowns.paths(), want)
				}
			}
		})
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
	writeDaemon(t, b.launchDaemon)

	err := b.daemon.Execute(t.Context(), []string{"uninstall"})

	if !errors.Is(err, service.ErrNeedsRoot) {
		t.Errorf("Execute(uninstall) error = %v, want %v", err, service.ErrNeedsRoot)
	}
	if !strings.Contains(err.Error(), "sudo") {
		t.Errorf("Execute(uninstall) error = %q, want it to say to use sudo", err)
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

func TestInstallHeadlessHandsTheToolchainRecordToTheUser(t *testing.T) {
	b := newLaunchdBench(t, true)
	b.pair(t)
	configDir := filepath.Join(b.dir, "config")
	b.daemon.Toolchain = &toolchain.Checker{Store: toolchain.NewStore(configDir), Runner: toolchaintest.Installed(t, allTools())}

	if err := b.daemon.Execute(t.Context(), []string{"install", "--headless"}); err != nil {
		t.Fatalf("Execute(install --headless) failed: %v", err)
	}

	for _, want := range []string{configDir, filepath.Dir(b.daemon.Toolchain.Store.Path), b.daemon.Toolchain.Store.Path} {
		if !slices.ContainsFunc(b.chowns.calls, func(call chownCall) bool { return call.path == want && call.uid == 501 }) {
			t.Errorf("chowned %q, want %s handed to uid 501", b.chowns.paths(), want)
		}
	}
}

func TestInstallHeadlessDryRunHandsNothingAndWritesNoToolchain(t *testing.T) {
	b := newLaunchdBench(t, true)
	b.pair(t)
	b.daemon.Toolchain = &toolchain.Checker{Store: toolchain.NewStore(filepath.Join(b.dir, "config")), Runner: toolchaintest.Installed(t, allTools())}

	if err := b.daemon.Execute(t.Context(), []string{"install", "--headless", "--dry-run"}); err != nil {
		t.Fatalf("Execute(install --headless --dry-run) failed: %v", err)
	}

	if _, err := os.Stat(b.daemon.Toolchain.Store.Path); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("dry run wrote the toolchain file: %v", err)
	}
	if slices.Contains(b.chowns.paths(), b.daemon.Toolchain.Store.Path) {
		t.Errorf("dry run chowned %q, want the toolchain file left alone", b.chowns.paths())
	}
}

func TestInstallHeadlessWithAMissingToolSaysThatSudoHasItsOwnPath(t *testing.T) {
	b := newLaunchdBench(t, true)
	b.pair(t)
	b.daemon.Toolchain = &toolchain.Checker{Store: toolchain.NewStore(filepath.Join(b.dir, "config")), Runner: toolchaintest.Installed(t, map[string]string{})}

	err := b.daemon.Execute(t.Context(), []string{"install", "--headless"})

	if !errors.Is(err, command.ErrToolchain) {
		t.Fatalf("Execute(install --headless) error = %v, want %v", err, command.ErrToolchain)
	}
	if !strings.Contains(err.Error(), "runs under sudo") {
		t.Errorf("Execute(install --headless) error = %q, want the sudo PATH hint", err)
	}
	if _, statErr := os.Stat(b.launchDaemon.UnitPath()); statErr == nil {
		t.Error("a refused install --headless still wrote the LaunchDaemon plist")
	}
	if commands := b.services.Commands(); len(commands) != 0 {
		t.Errorf("a refused install --headless ran %q, want nothing", commands)
	}
}
