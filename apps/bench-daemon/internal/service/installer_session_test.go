package service_test

import (
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
)

const (
	managername = "launchctl managername"
	printAgent  = "launchctl print gui/501/com.good-ground-collective.dash.bench-daemon"
	bootoutCmd  = "launchctl bootout gui/501/com.good-ground-collective.dash.bench-daemon"
	kickstart   = "launchctl kickstart -k gui/501/com.good-ground-collective.dash.bench-daemon"
)

// newBackgroundInstallation is a launchd installation whose session is the
// non-GUI "Background" session an SSH login gets. loaded says whether the
// agent is loaded; unit is the plist already on disk, or nil for none.
func newBackgroundInstallation(t *testing.T, loaded bool, unit []byte, bootstrap error) (service.Installer, *scriptedRunner) {
	t.Helper()

	printAnswer := errNotLoaded
	if loaded {
		printAnswer = nil
	}
	script := map[string][]error{"launchctl print": {printAnswer}}
	if bootstrap != nil {
		script["launchctl bootstrap"] = []error{bootstrap}
	}
	installer, runner := newLaunchdInstallation(t, script)
	runner.outputs["launchctl managername"] = "Background\n"

	if unit != nil {
		path := installer.Definition.UnitPath()
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatalf("create LaunchAgents: %v", err)
		}
		if err := os.WriteFile(path, unit, 0o644); err != nil {
			t.Fatalf("write plist: %v", err)
		}
	}
	return installer, runner
}

func renderedUnit(t *testing.T, installer service.Installer) []byte {
	t.Helper()

	unit, err := installer.Definition.Render()
	if err != nil {
		t.Fatalf("Render() failed: %v", err)
	}
	return unit
}

func assertNoSudoOrBootout(t *testing.T, runner *scriptedRunner) {
	t.Helper()

	for _, command := range runner.Commands() {
		if strings.HasPrefix(command, "sudo") {
			t.Errorf("ran %q; install must only print the sudo command", command)
		}
		if strings.Contains(command, "bootout") {
			t.Errorf("ran %q; install must not unload an agent it cannot reload", command)
		}
	}
}

func assertBothRecoveries(t *testing.T, installer service.Installer, message string) {
	t.Helper()

	for _, want := range []string{
		"`bench-daemon install`",
		"GUI session",
		"sudo launchctl bootstrap gui/501 " + installer.Definition.UnitPath(),
	} {
		if !strings.Contains(message, want) {
			t.Errorf("message = %q, want it to contain %q", message, want)
		}
	}
}

func TestInstallOutsideTheGUISessionRestartsALoadedAgentWithAnUnchangedPlist(t *testing.T) {
	installer, runner := newBackgroundInstallation(t, true, nil, nil)
	if err := os.MkdirAll(filepath.Dir(installer.Definition.UnitPath()), 0o755); err != nil {
		t.Fatalf("create LaunchAgents: %v", err)
	}
	if err := os.WriteFile(installer.Definition.UnitPath(), renderedUnit(t, installer), 0o644); err != nil {
		t.Fatalf("write plist: %v", err)
	}
	out := installer.Out

	if err := installer.Install(t.Context(), false); err != nil {
		t.Fatalf("Install() failed: %v", err)
	}

	if diff := cmp.Diff([]string{managername, printAgent, kickstart}, runner.Commands()); diff != "" {
		t.Errorf("commands run differ (-want +got):\n%s", diff)
	}
	assertNoSudoOrBootout(t, runner)
	if !strings.Contains(out.(*bytes.Buffer).String(), "Restarted") {
		t.Errorf("output = %q, want it to say the agent was restarted", out.(*bytes.Buffer).String())
	}
}

func TestInstallOutsideTheGUISessionRefusesToReplaceALoadedAgentsChangedPlist(t *testing.T) {
	old := []byte("<plist>an older plist</plist>\n")
	installer, runner := newBackgroundInstallation(t, true, old, nil)

	err := installer.Install(t.Context(), false)

	if err == nil {
		t.Fatal("Install() succeeded, want a refusal")
	}
	if diff := cmp.Diff([]string{managername, printAgent}, runner.Commands()); diff != "" {
		t.Errorf("commands run differ (-want +got):\n%s", diff)
	}
	assertNoSudoOrBootout(t, runner)
	for _, want := range []string{
		"`bench-daemon install`",
		"GUI session",
		"`" + bootoutCmd + "`",
		"nothing was changed",
	} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("refusal = %q, want it to contain %q", err, want)
		}
	}
	if strings.Contains(err.Error(), "sudo") {
		t.Errorf("refusal = %q, want no sudo command that would fail while the agent is loaded", err)
	}
	got, readErr := os.ReadFile(installer.Definition.UnitPath())
	if readErr != nil || string(got) != string(old) {
		t.Errorf("plist = %q, %v, want it left untouched", got, readErr)
	}
}

func TestInstallOutsideTheGUISessionSaysTheDaemonIsNotRunningWhenBootstrapFails(t *testing.T) {
	for _, code := range []int{125, 1} {
		t.Run(fmt.Sprintf("exit %d", code), func(t *testing.T) {
			installer, runner := newBackgroundInstallation(t, false, nil, exitError(code))
			out := installer.Out

			err := installer.Install(t.Context(), false)

			if err == nil {
				t.Fatalf("Install() with bootstrap exit %d succeeded, want an error", code)
			}
			if !strings.Contains(err.Error(), "the daemon is not running") {
				t.Errorf("error = %v, want it to say the daemon is not running", err)
			}
			assertBothRecoveries(t, installer, err.Error())
			assertNoSudoOrBootout(t, runner)
			if strings.Contains(out.(*bytes.Buffer).String(), "Installed and started") {
				t.Errorf("output = %q, want no success message", out.(*bytes.Buffer).String())
			}
		})
	}
}

func TestInstallOutsideTheGUISessionReportsAnUnreadablePlistInsteadOfRefusing(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root reads a mode 0o000 file")
	}
	installer, runner := newBackgroundInstallation(t, true, nil, nil)
	path := installer.Definition.UnitPath()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("create LaunchAgents: %v", err)
	}
	if err := os.WriteFile(path, renderedUnit(t, installer), 0o644); err != nil {
		t.Fatalf("write plist: %v", err)
	}
	if err := os.Chmod(path, 0o000); err != nil {
		t.Fatalf("chmod plist: %v", err)
	}
	t.Cleanup(func() { _ = os.Chmod(path, 0o644) })

	err := installer.Install(t.Context(), false)

	if err == nil {
		t.Fatal("Install() succeeded, want a read error")
	}
	if !errors.Is(err, fs.ErrPermission) {
		t.Errorf("error = %v, want it to wrap the permission error", err)
	}
	if !strings.Contains(err.Error(), path) {
		t.Errorf("error = %v, want it to name %s", err, path)
	}
	if strings.Contains(err.Error(), "would change") {
		t.Errorf("error = %v, want a read error, not the changed-file refusal", err)
	}
	if diff := cmp.Diff([]string{managername, printAgent}, runner.Commands()); diff != "" {
		t.Errorf("commands run differ (-want +got):\n%s", diff)
	}
}

func TestInstallOutsideTheGUISessionLoadsAnAgentThatIsNotLoaded(t *testing.T) {
	installer, runner := newBackgroundInstallation(t, false, nil, nil)

	if err := installer.Install(t.Context(), false); err != nil {
		t.Fatalf("Install() failed: %v", err)
	}

	want := []string{managername, printAgent, "launchctl bootstrap gui/501 " + installer.Definition.UnitPath()}
	if diff := cmp.Diff(want, runner.Commands()); diff != "" {
		t.Errorf("commands run differ (-want +got):\n%s", diff)
	}
}

func TestInstallInTheGUISessionSaysTheDaemonIsNotRunningWhenBootstrapFails(t *testing.T) {
	installer, _ := newLaunchdInstallation(t, map[string][]error{
		"launchctl print":     {errNotLoaded},
		"launchctl bootstrap": {exitError(125)},
	})
	out := installer.Out

	err := installer.Install(t.Context(), false)

	if err == nil || !strings.Contains(err.Error(), "the daemon is not running") ||
		!strings.Contains(err.Error(), "launchctl bootstrap gui/501 "+installer.Definition.UnitPath()) {
		t.Errorf("Install() error = %v, want the daemon is not running and the bootstrap command", err)
	}
	if strings.Contains(out.(*bytes.Buffer).String(), "Installed and started") {
		t.Errorf("output = %q, want no success message", out.(*bytes.Buffer).String())
	}
}

func TestInstallDryRunOutsideTheGUISessionPrintsTheInPlaceRestart(t *testing.T) {
	installer, runner := newBackgroundInstallation(t, true, nil, nil)
	if err := os.MkdirAll(filepath.Dir(installer.Definition.UnitPath()), 0o755); err != nil {
		t.Fatalf("create LaunchAgents: %v", err)
	}
	if err := os.WriteFile(installer.Definition.UnitPath(), renderedUnit(t, installer), 0o644); err != nil {
		t.Fatalf("write plist: %v", err)
	}
	out := installer.Out

	if err := installer.Install(t.Context(), true); err != nil {
		t.Fatalf("Install(dry run) failed: %v", err)
	}

	if diff := cmp.Diff([]string{managername, printAgent}, runner.Commands()); diff != "" {
		t.Errorf("dry run ran mutating commands (-want +got):\n%s", diff)
	}
	if !strings.Contains(out.(*bytes.Buffer).String(), "Would run: "+kickstart) {
		t.Errorf("dry run output = %q, want the kickstart it would run", out.(*bytes.Buffer).String())
	}
}

func TestInstallDryRunInTheGUISessionPrintsTheBootstrap(t *testing.T) {
	installer, _ := newLaunchdInstallation(t, map[string][]error{"launchctl print": {errNotLoaded}})
	out := installer.Out

	if err := installer.Install(t.Context(), true); err != nil {
		t.Fatalf("Install(dry run) failed: %v", err)
	}

	if !strings.Contains(out.(*bytes.Buffer).String(), "Would run: launchctl bootstrap gui/501 ") {
		t.Errorf("dry run output = %q, want the bootstrap it would run", out.(*bytes.Buffer).String())
	}
}

func TestLaunchdIsRunningNeedsARunningStateAndAPID(t *testing.T) {
	launchd := service.Launchd{Environment: service.Environment{UID: "501"}}
	tests := []struct {
		name   string
		output string
		err    error
		want   bool
	}{
		{name: "running", output: "{\n\tstate = running\n\tpid = 4321\n}\n", want: true},
		{name: "waiting to restart", output: "{\n\tstate = not running\n\tlast exit code = 1\n}\n"},
		{name: "running without a pid", output: "{\n\tstate = running\n}\n"},
		{name: "not loaded", err: errNotLoaded},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := launchd.IsRunning([]byte(test.output), test.err); got != test.want {
				t.Errorf("IsRunning() = %v, want %v", got, test.want)
			}
		})
	}
}
