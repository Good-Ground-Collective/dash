package service_test

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/servicetest"
)

var errNotLoaded = errors.New("exit status 113")

type installation struct {
	installer service.Installer
	runner    *servicetest.Runner
	out       *bytes.Buffer
	home      string
}

func newInstallation(t *testing.T, goos string) installation {
	t.Helper()

	home := t.TempDir()
	definition, err := service.For(goos, service.Environment{
		Executable: filepath.Join(home, "bin", "bench-daemon"),
		Home:       home,
		ConfigDir:  filepath.Join(home, ".config"),
		Username:   "bench",
		UID:        "501",
	})
	if err != nil {
		t.Fatalf("For(%q) failed: %v", goos, err)
	}

	runner := &servicetest.Runner{}
	if goos == "darwin" {
		runner.Failures = map[string]error{"launchctl print": errNotLoaded}
		runner.Outputs = map[string]string{"launchctl managername": "Aqua\n"}
	}
	out := &bytes.Buffer{}
	return installation{
		installer: service.Installer{Definition: definition, Runner: runner, Out: out},
		runner:    runner,
		out:       out,
		home:      home,
	}
}

func filesUnder(t *testing.T, dir string) []string {
	t.Helper()

	var files []string
	err := filepath.WalkDir(dir, func(path string, entry fs.DirEntry, err error) error {
		if err == nil && !entry.IsDir() {
			files = append(files, path)
		}
		return err
	})
	if err != nil {
		t.Fatalf("walk %s: %v", dir, err)
	}
	return files
}

func TestInstallWritesTheUnitAndStartsTheService(t *testing.T) {
	tests := []struct {
		goos         string
		wantCommands []string
	}{
		{
			goos: "darwin",
			wantCommands: []string{
				"launchctl managername",
				"launchctl print gui/501/com.good-ground-collective.dash.bench-daemon",
				"launchctl bootstrap gui/501 {unit}",
			},
		},
		{
			goos: "linux",
			wantCommands: []string{
				"loginctl enable-linger bench",
				"systemctl --user daemon-reload",
				"systemctl --user enable bench-daemon.service",
				"systemctl --user restart bench-daemon.service",
			},
		},
	}
	for _, test := range tests {
		t.Run(test.goos, func(t *testing.T) {
			b := newInstallation(t, test.goos)
			unitPath := b.installer.Definition.UnitPath()

			if err := b.installer.Install(t.Context(), false); err != nil {
				t.Fatalf("Install() failed: %v", err)
			}

			wantUnit, err := b.installer.Definition.Render()
			if err != nil {
				t.Fatalf("Render() failed: %v", err)
			}
			gotUnit, err := os.ReadFile(unitPath)
			if err != nil {
				t.Fatalf("read unit: %v", err)
			}
			if diff := cmp.Diff(string(wantUnit), string(gotUnit)); diff != "" {
				t.Errorf("unit file differs (-want +got):\n%s", diff)
			}

			var want []string
			for _, command := range test.wantCommands {
				want = append(want, strings.ReplaceAll(command, "{unit}", unitPath))
			}
			if diff := cmp.Diff(want, b.runner.Commands()); diff != "" {
				t.Errorf("commands run differ (-want +got):\n%s", diff)
			}
			if !strings.Contains(b.out.String(), "Logs: ") {
				t.Errorf("Install() output = %q, want it to say where logs go", b.out.String())
			}
		})
	}
}

func TestInstallDryRunPrintsAndChangesNothing(t *testing.T) {
	for _, goos := range []string{"darwin", "linux"} {
		t.Run(goos, func(t *testing.T) {
			b := newInstallation(t, goos)

			if err := b.installer.Install(t.Context(), true); err != nil {
				t.Fatalf("Install(dry run) failed: %v", err)
			}

			for _, command := range b.runner.Commands() {
				if command != "launchctl managername" {
					t.Errorf("dry run ran %q, want only the read-only session check", command)
				}
			}
			if got := filesUnder(t, b.home); len(got) != 0 {
				t.Errorf("dry run wrote files: %q", got)
			}
			unitPath := b.installer.Definition.UnitPath()
			for _, want := range []string{"Would write " + unitPath, " run", "Would run: "} {
				if !strings.Contains(b.out.String(), want) {
					t.Errorf("dry run output = %q, want it to contain %q", b.out.String(), want)
				}
			}
		})
	}
}

func TestInstallOnLinuxPrintsTheLingerCommandWhenItCannotRunIt(t *testing.T) {
	b := newInstallation(t, "linux")
	b.runner.Failures = map[string]error{"enable-linger": errors.New("Interactive authentication required")}

	if err := b.installer.Install(t.Context(), false); err != nil {
		t.Fatalf("Install() failed: %v", err)
	}

	if !strings.Contains(b.out.String(), "Run it yourself to finish") || !strings.Contains(b.out.String(), "`loginctl enable-linger bench`") {
		t.Errorf("Install() output = %q, want the exact linger command", b.out.String())
	}
	if got := b.runner.Commands(); got[len(got)-1] != "systemctl --user restart bench-daemon.service" {
		t.Errorf("commands run = %q, want the service started after the linger failure", got)
	}
}

func TestInstallFailsWhenTheServiceDoesNotStart(t *testing.T) {
	b := newInstallation(t, "darwin")
	boom := errors.New("bootstrap failed")
	b.runner.Failures["bootstrap"] = boom

	err := b.installer.Install(t.Context(), false)

	if !errors.Is(err, boom) {
		t.Errorf("Install() error = %v, want %v", err, boom)
	}
}

func TestInstallOverAnInstalledServiceStopsItFirst(t *testing.T) {
	b := newInstallation(t, "linux")
	if err := b.installer.Install(t.Context(), false); err != nil {
		t.Fatalf("first Install() failed: %v", err)
	}
	before := len(b.runner.Commands())

	if err := b.installer.Install(t.Context(), false); err != nil {
		t.Fatalf("second Install() failed: %v", err)
	}

	got := b.runner.Commands()[before]
	if want := "systemctl --user disable --now bench-daemon.service"; got != want {
		t.Errorf("first command of the reinstall = %q, want %q", got, want)
	}
}

func TestUninstallStopsTheServiceAndLeavesNothingBehind(t *testing.T) {
	tests := []struct {
		goos         string
		wantCommands []string
	}{
		{goos: "darwin", wantCommands: []string{"launchctl bootout gui/501/com.good-ground-collective.dash.bench-daemon"}},
		{goos: "linux", wantCommands: []string{
			"systemctl --user disable --now bench-daemon.service",
			"systemctl --user daemon-reload",
		}},
	}
	for _, test := range tests {
		t.Run(test.goos, func(t *testing.T) {
			b := newInstallation(t, test.goos)
			if err := b.installer.Install(t.Context(), false); err != nil {
				t.Fatalf("Install() failed: %v", err)
			}
			installCommands := len(b.runner.Commands())
			logDir := filepath.Join(b.home, "Library", "Logs", "bench-daemon")
			if test.goos == "darwin" {
				if err := os.WriteFile(filepath.Join(logDir, "bench-daemon.log"), []byte("started\n"), 0o600); err != nil {
					t.Fatalf("write log: %v", err)
				}
			}

			if err := b.installer.Uninstall(t.Context(), false); err != nil {
				t.Fatalf("Uninstall() failed: %v", err)
			}

			if diff := cmp.Diff(test.wantCommands, b.runner.Commands()[installCommands:]); diff != "" {
				t.Errorf("commands run differ (-want +got):\n%s", diff)
			}
			if got := filesUnder(t, b.home); len(got) != 0 {
				t.Errorf("uninstall left files behind: %q", got)
			}
			if _, err := os.Stat(logDir); !errors.Is(err, fs.ErrNotExist) {
				t.Errorf("log directory still exists: %v", err)
			}
		})
	}
}

func TestUninstallOnLinuxSaysLingeringStaysOn(t *testing.T) {
	b := newInstallation(t, "linux")
	if err := b.installer.Install(t.Context(), false); err != nil {
		t.Fatalf("Install() failed: %v", err)
	}
	b.out.Reset()

	if err := b.installer.Uninstall(t.Context(), false); err != nil {
		t.Fatalf("Uninstall() failed: %v", err)
	}

	if !strings.Contains(b.out.String(), "loginctl disable-linger bench") {
		t.Errorf("Uninstall() output = %q, want the command that turns lingering off", b.out.String())
	}
}

func TestUninstallWhenNotInstalledDoesNothing(t *testing.T) {
	b := newInstallation(t, "linux")

	if err := b.installer.Uninstall(t.Context(), false); err != nil {
		t.Fatalf("Uninstall() failed: %v", err)
	}

	if got := b.runner.Commands(); len(got) != 0 {
		t.Errorf("Uninstall() ran commands: %q", got)
	}
	if !strings.Contains(b.out.String(), "not installed") {
		t.Errorf("Uninstall() output = %q, want it to say nothing is installed", b.out.String())
	}
}

func TestUninstallDryRunPrintsAndChangesNothing(t *testing.T) {
	b := newInstallation(t, "darwin")
	if err := b.installer.Install(t.Context(), false); err != nil {
		t.Fatalf("Install() failed: %v", err)
	}
	installCommands := len(b.runner.Commands())
	b.out.Reset()

	if err := b.installer.Uninstall(t.Context(), true); err != nil {
		t.Fatalf("Uninstall(dry run) failed: %v", err)
	}

	if got := b.runner.Commands(); len(got) != installCommands {
		t.Errorf("dry run ran commands: %q", got[installCommands:])
	}
	if !b.installer.Installed() {
		t.Error("dry run removed the unit file")
	}
	if !strings.Contains(b.out.String(), "Would run: launchctl bootout") || !strings.Contains(b.out.String(), "Would remove "+b.installer.Definition.UnitPath()) {
		t.Errorf("dry run output = %q, want the planned commands and removals", b.out.String())
	}
}

type exitError int

func (e exitError) Error() string { return fmt.Sprintf("exit status %d", int(e)) }

func (e exitError) ExitCode() int { return int(e) }

// scriptedRunner answers each command by the first fragment of its text found
// in script, one answer per call and the last answer for every call after.
type scriptedRunner struct {
	mu       sync.Mutex
	script   map[string][]error
	outputs  map[string]string
	commands []string
}

func (r *scriptedRunner) Run(_ context.Context, command service.Command) ([]byte, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	text := command.String()
	r.commands = append(r.commands, text)
	for fragment, output := range r.outputs {
		if strings.Contains(text, fragment) {
			return []byte(output), nil
		}
	}
	for fragment, answers := range r.script {
		if !strings.Contains(text, fragment) {
			continue
		}
		answer := answers[0]
		if len(answers) > 1 {
			r.script[fragment] = answers[1:]
		}
		return []byte("simulated output"), answer
	}
	return nil, nil
}

func (r *scriptedRunner) Commands() []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]string(nil), r.commands...)
}

func newLaunchdInstallation(t *testing.T, script map[string][]error) (service.Installer, *scriptedRunner) {
	t.Helper()

	b := newInstallation(t, "darwin")
	runner := &scriptedRunner{script: script, outputs: map[string]string{"launchctl managername": "Aqua\n"}}
	b.installer.Runner = runner
	b.installer.UnloadTimeout = 50 * time.Millisecond
	b.installer.PollInterval = time.Millisecond
	return b.installer, runner
}

func TestInstallOnLaunchdWaitsForTheServiceToUnloadBeforeBootstrapping(t *testing.T) {
	const (
		print     = "launchctl print gui/501/com.good-ground-collective.dash.bench-daemon"
		bootout   = "launchctl bootout gui/501/com.good-ground-collective.dash.bench-daemon"
		bootstrap = "launchctl bootstrap gui/501 {unit}"
	)
	tests := []struct {
		name         string
		script       map[string][]error
		wantCommands []string
		wantErr      []string
	}{
		{
			name:         "not loaded",
			script:       map[string][]error{"launchctl print": {errNotLoaded}},
			wantCommands: []string{print, bootstrap},
		},
		{
			name:         "loaded then unloads",
			script:       map[string][]error{"launchctl print": {nil, nil, nil, errNotLoaded}},
			wantCommands: []string{print, bootout, print, print, print, bootstrap},
		},
		{
			name: "bootstrap exit 5 then success",
			script: map[string][]error{
				"launchctl print":     {nil, errNotLoaded},
				"launchctl bootstrap": {exitError(5), nil},
			},
			wantCommands: []string{print, bootout, print, bootstrap, bootstrap},
		},
		{
			name: "bootstrap exit 5 twice",
			script: map[string][]error{
				"launchctl print":     {errNotLoaded},
				"launchctl bootstrap": {exitError(5)},
			},
			wantCommands: []string{print, bootstrap, bootstrap},
			wantErr:      []string{"exit status 5", "the service is not loaded", bootstrap},
		},
		{
			name: "bootstrap fails for another reason",
			script: map[string][]error{
				"launchctl print":     {errNotLoaded},
				"launchctl bootstrap": {exitError(1)},
			},
			wantCommands: []string{print, bootstrap},
			wantErr:      []string{"exit status 1"},
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			installer, runner := newLaunchdInstallation(t, test.script)
			unitPath := installer.Definition.UnitPath()

			err := installer.Install(t.Context(), false)

			want := []string{"launchctl managername"}
			for _, command := range test.wantCommands {
				want = append(want, strings.ReplaceAll(command, "{unit}", unitPath))
			}
			if diff := cmp.Diff(want, runner.Commands()); diff != "" {
				t.Errorf("commands run differ (-want +got):\n%s", diff)
			}
			if len(test.wantErr) == 0 {
				if err != nil {
					t.Errorf("Install() failed: %v", err)
				}
				return
			}
			for _, wantErr := range test.wantErr {
				wantErr = strings.ReplaceAll(wantErr, "{unit}", unitPath)
				if err == nil || !strings.Contains(err.Error(), wantErr) {
					t.Errorf("Install() error = %v, want it to contain %q", err, wantErr)
				}
			}
		})
	}
}

func TestInstallOnLaunchdFailsNamingTheLabelWhenTheServiceNeverUnloads(t *testing.T) {
	installer, runner := newLaunchdInstallation(t, map[string][]error{"launchctl print": {nil}})

	err := installer.Install(t.Context(), false)

	wantManual := "launchctl bootstrap gui/501 " + installer.Definition.UnitPath()
	for _, want := range []string{"com.good-ground-collective.dash.bench-daemon is still loaded", wantManual} {
		if err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("Install() error = %v, want it to contain %q", err, want)
		}
	}
	for _, command := range runner.Commands() {
		if strings.Contains(command, "launchctl bootstrap") {
			t.Errorf("ran %q although the service never unloaded", command)
		}
	}
	if got := runner.Commands(); len(got) < 3 || !strings.Contains(got[2], "bootout") {
		t.Errorf("commands = %q, want a bootout then repeated prints", got)
	}
}
