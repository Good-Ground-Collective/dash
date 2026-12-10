package service_test

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/servicetest"
)

const (
	daemonLabel   = "com.good-ground-collective.dash.bench-daemon"
	printDaemon   = "launchctl print system/" + daemonLabel
	bootoutDaemon = "launchctl bootout system/" + daemonLabel
	printAgentCmd = "launchctl print gui/501/" + daemonLabel
	bootoutAgent  = "launchctl bootout gui/501/" + daemonLabel
)

type handover struct {
	Path     string
	UID, GID int
}

type headlessInstallation struct {
	installer service.Installer
	runner    *servicetest.Runner
	out       *bytes.Buffer
	home      string
	daemon    service.LaunchDaemon
	agent     service.Launchd
	handed    *[]handover
}

func newHeadlessInstallation(t *testing.T, root bool) headlessInstallation {
	t.Helper()

	home := t.TempDir()
	env := service.Environment{
		Executable: filepath.Join(home, "bin", "bench-daemon"),
		Home:       home,
		Username:   "bench",
		UID:        "501",
		GID:        "20",
	}
	daemon := service.LaunchDaemon{Environment: env, UnitDirectory: filepath.Join(t.TempDir(), "LaunchDaemons")}
	agent := service.Launchd{Environment: env}
	runner := &servicetest.Runner{Failures: map[string]error{"launchctl print": errNotLoaded}}
	out := &bytes.Buffer{}
	handed := &[]handover{}

	return headlessInstallation{
		installer: service.Installer{
			Definition: daemon,
			Other:      agent,
			Runner:     runner,
			Out:        out,
			IsRoot:     func() bool { return root },
			Chown: func(path string, uid, gid int) error {
				*handed = append(*handed, handover{path, uid, gid})
				return nil
			},
		},
		runner: runner,
		out:    out,
		home:   home,
		daemon: daemon,
		agent:  agent,
		handed: handed,
	}
}

func writeUnitFile(t *testing.T, path string) {
	t.Helper()

	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("create %s: %v", filepath.Dir(path), err)
	}
	if err := os.WriteFile(path, []byte("unit\n"), 0o644); err != nil {
		t.Fatalf("write %s: %v", path, err)
	}
}

func writeDaemonFile(t *testing.T, daemon service.LaunchDaemon) {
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

func TestHeadlessInstallWritesTheDaemonAndLoadsItIntoTheSystemDomain(t *testing.T) {
	b := newHeadlessInstallation(t, true)

	if err := b.installer.Install(t.Context(), false); err != nil {
		t.Fatalf("Install() failed: %v", err)
	}

	unitPath := b.daemon.UnitPath()
	info, err := os.Stat(unitPath)
	if err != nil {
		t.Fatalf("stat %s: %v", unitPath, err)
	}
	if info.Mode().Perm() != 0o644 {
		t.Errorf("%s mode = %v, want 0644", unitPath, info.Mode().Perm())
	}
	wantCommands := []string{printDaemon, "launchctl bootstrap system " + unitPath}
	if diff := cmp.Diff(wantCommands, b.runner.Commands()); diff != "" {
		t.Errorf("commands run differ (-want +got):\n%s", diff)
	}
	for _, command := range b.runner.Commands() {
		if strings.Contains(command, "managername") || strings.Contains(command, "gui/") || strings.HasPrefix(command, "sudo") {
			t.Errorf("ran %q; a headless install loads into the system domain from any session without sudo", command)
		}
	}
}

func TestHeadlessInstallHandsTheLogDirectoryToTheUser(t *testing.T) {
	b := newHeadlessInstallation(t, true)

	if err := b.installer.Install(t.Context(), false); err != nil {
		t.Fatalf("Install() failed: %v", err)
	}

	logs := filepath.Join(b.home, "Library", "Logs", "bench-daemon")
	want := []handover{{logs, 501, 20}}
	if diff := cmp.Diff(want, *b.handed); diff != "" {
		t.Errorf("paths handed to the user differ (-want +got):\n%s", diff)
	}
}

func TestHeadlessInstallWithoutRootSaysToUseSudoAndChangesNothing(t *testing.T) {
	b := newHeadlessInstallation(t, false)

	err := b.installer.Install(t.Context(), false)

	if !errors.Is(err, service.ErrNeedsRoot) {
		t.Fatalf("Install() error = %v, want %v", err, service.ErrNeedsRoot)
	}
	if !strings.Contains(err.Error(), "sudo bench-daemon install --headless") {
		t.Errorf("Install() error = %q, want it to say to use sudo", err)
	}
	if _, statErr := os.Stat(b.daemon.UnitPath()); statErr == nil {
		t.Error("Install() wrote the daemon's plist without root")
	}
	if got := b.runner.Commands(); len(got) != 0 {
		t.Errorf("Install() ran commands without root: %q", got)
	}
}

func TestHeadlessInstallDryRunWithoutRootPrintsThePlan(t *testing.T) {
	b := newHeadlessInstallation(t, false)

	if err := b.installer.Install(t.Context(), true); err != nil {
		t.Fatalf("Install(dry run) failed: %v", err)
	}

	if !strings.Contains(b.out.String(), "Would run: launchctl bootstrap system") {
		t.Errorf("dry run output = %q, want the planned bootstrap", b.out.String())
	}
	if _, err := os.Stat(b.daemon.UnitPath()); err == nil {
		t.Error("dry run wrote the plist")
	}
}

func TestHeadlessInstallRefusesToRunTheDaemonAsRoot(t *testing.T) {
	b := newHeadlessInstallation(t, true)
	b.installer.Definition = service.LaunchDaemon{Environment: service.Environment{Username: "root", UID: "0", GID: "0"}, UnitDirectory: filepath.Dir(b.daemon.UnitPath())}

	err := b.installer.Install(t.Context(), false)

	if !errors.Is(err, service.ErrHeadlessAsRoot) {
		t.Errorf("Install() error = %v, want %v", err, service.ErrHeadlessAsRoot)
	}
}

func TestHeadlessInstallReplacesALoadedLaunchAgent(t *testing.T) {
	b := newHeadlessInstallation(t, true)
	writeUnitFile(t, b.agent.UnitPath())
	b.runner.Failures = map[string]error{printDaemon: errNotLoaded}

	if err := b.installer.Install(t.Context(), false); err != nil {
		t.Fatalf("Install() failed: %v", err)
	}

	if _, err := os.Stat(b.agent.UnitPath()); err == nil {
		t.Error("Install() left the LaunchAgent's plist beside the LaunchDaemon")
	}
	commands := b.runner.Commands()
	if len(commands) < 2 || commands[0] != printAgentCmd || commands[1] != bootoutAgent {
		t.Errorf("commands = %q, want the agent printed and booted out first", commands)
	}
	if got := commands[len(commands)-1]; got != "launchctl bootstrap system "+b.daemon.UnitPath() {
		t.Errorf("last command = %q, want the daemon bootstrapped last", got)
	}
}

func TestHeadlessInstallDoesNotBootOutAnAgentThatIsNotLoaded(t *testing.T) {
	b := newHeadlessInstallation(t, true)
	writeUnitFile(t, b.agent.UnitPath())

	if err := b.installer.Install(t.Context(), false); err != nil {
		t.Fatalf("Install() failed: %v", err)
	}

	if _, err := os.Stat(b.agent.UnitPath()); err == nil {
		t.Error("Install() left the LaunchAgent's plist behind")
	}
	for _, command := range b.runner.Commands() {
		if command == bootoutAgent {
			t.Errorf("ran %q for an agent launchd does not have loaded", command)
		}
	}
}

func TestAgentInstallReplacesAHeadlessDaemonWhenRoot(t *testing.T) {
	b := newHeadlessInstallation(t, true)
	writeDaemonFile(t, b.daemon)
	b.runner.Failures = map[string]error{printAgentCmd: errNotLoaded}
	b.runner.Outputs = map[string]string{"launchctl managername": "Aqua\n"}
	agentInstaller := service.Installer{Definition: b.agent, Other: b.daemon, Runner: b.runner, Out: b.out, IsRoot: func() bool { return true }, Chown: func(string, int, int) error { return nil }}

	if err := agentInstaller.Install(t.Context(), false); err != nil {
		t.Fatalf("Install() failed: %v", err)
	}

	if _, err := os.Stat(b.daemon.UnitPath()); err == nil {
		t.Error("Install() left the LaunchDaemon's plist beside the LaunchAgent")
	}
	if _, err := os.Stat(b.agent.UnitPath()); err != nil {
		t.Errorf("Install() did not write the LaunchAgent's plist: %v", err)
	}
	if !slices.Contains(b.runner.Commands(), bootoutDaemon) {
		t.Errorf("commands = %q, want the daemon booted out", b.runner.Commands())
	}
}

func TestAgentInstallWithoutRootRefusesToLeaveAHeadlessDaemonBehind(t *testing.T) {
	b := newHeadlessInstallation(t, false)
	writeDaemonFile(t, b.daemon)
	b.runner.Outputs = map[string]string{"launchctl managername": "Aqua\n"}
	agentInstaller := service.Installer{Definition: b.agent, Other: b.daemon, Runner: b.runner, Out: b.out, IsRoot: func() bool { return false }}

	err := agentInstaller.Install(t.Context(), false)

	if !errors.Is(err, service.ErrNeedsRoot) {
		t.Fatalf("Install() error = %v, want %v", err, service.ErrNeedsRoot)
	}
	if _, statErr := os.Stat(b.agent.UnitPath()); statErr == nil {
		t.Error("Install() wrote a LaunchAgent while the LaunchDaemon was still installed")
	}
	if _, statErr := os.Stat(b.daemon.UnitPath()); statErr != nil {
		t.Errorf("Install() removed the LaunchDaemon without root: %v", statErr)
	}
}

func TestHeadlessUninstallBootsOutTheDaemonAndRemovesItsFiles(t *testing.T) {
	b := newHeadlessInstallation(t, true)
	writeDaemonFile(t, b.daemon)
	logs := filepath.Join(b.home, "Library", "Logs", "bench-daemon")
	writeUnitFile(t, filepath.Join(logs, "bench-daemon.log"))

	if err := b.installer.Uninstall(t.Context(), false); err != nil {
		t.Fatalf("Uninstall() failed: %v", err)
	}

	if diff := cmp.Diff([]string{bootoutDaemon}, b.runner.Commands()); diff != "" {
		t.Errorf("commands run differ (-want +got):\n%s", diff)
	}
	for _, path := range []string{b.daemon.UnitPath(), logs} {
		if _, err := os.Stat(path); err == nil {
			t.Errorf("Uninstall() left %s behind", path)
		}
	}
}

func TestHeadlessUninstallWithoutRootSaysToUseSudo(t *testing.T) {
	b := newHeadlessInstallation(t, false)
	writeDaemonFile(t, b.daemon)

	err := b.installer.Uninstall(t.Context(), false)

	if !errors.Is(err, service.ErrNeedsRoot) {
		t.Fatalf("Uninstall() error = %v, want %v", err, service.ErrNeedsRoot)
	}
	if !strings.Contains(err.Error(), "sudo bench-daemon uninstall") {
		t.Errorf("Uninstall() error = %q, want it to say to use sudo", err)
	}
	if _, statErr := os.Stat(b.daemon.UnitPath()); statErr != nil {
		t.Errorf("Uninstall() removed the plist without root: %v", statErr)
	}
	if got := b.runner.Commands(); len(got) != 0 {
		t.Errorf("Uninstall() ran commands without root: %q", got)
	}
}

func TestHeadlessIsRunningNeedsARunningStateAndAPID(t *testing.T) {
	daemon := service.LaunchDaemon{}

	if !daemon.IsRunning([]byte("{\n\tstate = running\n\tpid = 312\n}\n"), nil) {
		t.Error("IsRunning(running with a pid) = false, want true")
	}
	if daemon.IsRunning([]byte("{\n\tstate = not running\n}\n"), nil) {
		t.Error("IsRunning(not running) = true, want false")
	}
	if daemon.RunningCheck().String() != printDaemon {
		t.Errorf("RunningCheck() = %q, want %q", daemon.RunningCheck(), printDaemon)
	}
}

func TestHeadlessIsMacOnly(t *testing.T) {
	unsupported, err := service.Headless("linux", service.Environment{})
	if !errors.Is(err, service.ErrHeadlessUnsupported) {
		t.Errorf("Headless(linux) error = %v, want %v", err, service.ErrHeadlessUnsupported)
	}
	if unsupported != (service.LaunchDaemon{}) {
		t.Errorf("Headless(linux) = %+v, want the zero LaunchDaemon", unsupported)
	}
	got, err := service.Headless("darwin", service.Environment{})
	if err != nil {
		t.Fatalf("Headless(darwin) failed: %v", err)
	}
	if got.Mode() != "headless" || !got.RequiresRoot() {
		t.Errorf("Headless(darwin) = mode %q, requires root %v, want headless and true", got.Mode(), got.RequiresRoot())
	}
}
