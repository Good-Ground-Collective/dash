package command_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/command"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/releasetest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/selfupdate"
)

const (
	currentBinary = "current binary"
	latestBinary  = "latest binary"
)

func newUpdatingBench(t *testing.T, current string) (bench, string) {
	t.Helper()

	signer, err := releasetest.NewSigner()
	if err != nil {
		t.Fatalf("create signer: %v", err)
	}
	releases := releasetest.New(t, releasetest.Release{
		Tag:      "bench-daemon-v0.2.0",
		Binaries: map[string]string{"bench-daemon-linux-amd64": latestBinary},
		SignWith: signer,
	})
	b := newBench(t, newServer(t, dashtest.Options{}))
	binary := filepath.Join(b.dir, "bin", "bench-daemon")
	if err := os.MkdirAll(filepath.Dir(binary), 0o700); err != nil {
		t.Fatalf("create bin: %v", err)
	}
	if err := os.WriteFile(binary, []byte(currentBinary), 0o755); err != nil {
		t.Fatalf("write binary: %v", err)
	}
	b.daemon.Updater = &selfupdate.Updater{
		Current:      current,
		OS:           "linux",
		Arch:         "amd64",
		Repo:         releasetest.Repo,
		APIURL:       releases.URL,
		SigningKey:   signer.PublicKeyLine(),
		Executable:   binary,
		StatePath:    filepath.Join(b.dir, "update-check.json"),
		InitialDelay: time.Millisecond,
	}
	return b, binary
}

func readBinary(t *testing.T, path string) string {
	t.Helper()

	content, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read binary: %v", err)
	}
	return string(content)
}

func storeOptOut(t *testing.T, b bench) {
	t.Helper()

	path := b.daemon.Settings.Path()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatalf("create config dir: %v", err)
	}
	if err := os.WriteFile(path, []byte(`{"autoUpdate": false}`), 0o600); err != nil {
		t.Fatalf("write config: %v", err)
	}
}

func environment(values map[string]string) func(string) string {
	return func(name string) string { return values[name] }
}

func TestRunAsAnInstalledServiceUpdatesItselfAndExitsCleanly(t *testing.T) {
	b, binary := newUpdatingBench(t, "0.1.0")
	server := newServer(t, dashtest.Options{})
	b.daemon.Getenv = environment(map[string]string{"BENCH_DAEMON_SERVICE": "1"})
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()

	if err := b.daemon.Execute(ctx, []string{"run"}); err != nil {
		t.Fatalf("run failed: %v", err)
	}

	if ctx.Err() != nil {
		t.Fatal("run kept going until the test timed out, want it to exit after the update")
	}
	if got := readBinary(t, binary); got != latestBinary {
		t.Errorf("binary = %q, want %q", got, latestBinary)
	}
}

func TestRunByHandDoesNotReplaceItself(t *testing.T) {
	tests := []struct {
		name   string
		env    map[string]string
		self   string
		optOut bool
	}{
		{name: "no service variable", env: map[string]string{}, self: "0.1.0"},
		{name: "opted out in the config file, which pair keeps", env: map[string]string{"BENCH_DAEMON_SERVICE": "1"}, self: "0.1.0", optOut: true},
		{name: "development build", env: map[string]string{"BENCH_DAEMON_SERVICE": "1"}, self: "dev"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			b, binary := newUpdatingBench(t, test.self)
			server := newServer(t, dashtest.Options{})
			b.daemon.Getenv = environment(test.env)
			if test.optOut {
				storeOptOut(t, b)
			}
			if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
				t.Fatalf("Pair() failed: %v", err)
			}
			ctx, cancel := context.WithTimeout(t.Context(), 300*time.Millisecond)
			defer cancel()

			if err := b.daemon.Execute(ctx, []string{"run"}); err != nil {
				t.Fatalf("run failed: %v", err)
			}

			if ctx.Err() == nil {
				t.Error("run exited by itself, want it to keep running until stopped")
			}
			if got := readBinary(t, binary); got != currentBinary {
				t.Errorf("binary = %q, want it untouched", got)
			}
		})
	}
}

func TestUpdateCommandInstallsOnDemandAndCheckOnlyReports(t *testing.T) {
	b, binary := newUpdatingBench(t, "0.1.0")

	if err := b.daemon.Execute(t.Context(), []string{"update", "--check"}); err != nil {
		t.Fatalf("update --check failed: %v", err)
	}
	if got := readBinary(t, binary); got != currentBinary {
		t.Errorf("binary after --check = %q, want it untouched", got)
	}
	if !strings.Contains(b.out.String(), "Version 0.2.0 is available") {
		t.Errorf("update --check output = %q, want the newer version named", b.out.String())
	}

	if err := b.daemon.Execute(t.Context(), []string{"update"}); err != nil {
		t.Fatalf("update failed: %v", err)
	}
	if got := readBinary(t, binary); got != latestBinary {
		t.Errorf("binary after update = %q, want %q", got, latestBinary)
	}
}

func TestStatusShowsTheVersionAndTheLastUpdateCheck(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b, _ := newUpdatingBench(t, "0.1.0")
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}

	if err := b.daemon.Status(t.Context()); err != nil {
		t.Fatalf("Status() failed: %v", err)
	}
	if got := b.out.String(); !strings.Contains(got, "Version 0.1.0.") || !strings.Contains(got, "No update check yet.") {
		t.Errorf("Status() output = %q, want the version and no check yet", got)
	}

	if err := b.daemon.Update(t.Context(), true); err != nil {
		t.Fatalf("Update(check) failed: %v", err)
	}
	b.out.Reset()
	if err := b.daemon.Status(t.Context()); err != nil {
		t.Fatalf("Status() failed: %v", err)
	}
	if got := b.out.String(); !strings.Contains(got, "Last update check") || !strings.Contains(got, "version 0.2.0 is available") {
		t.Errorf("Status() output = %q, want the last check", got)
	}
}

func TestUpdateWithoutAnUpdaterIsRefused(t *testing.T) {
	b := newBench(t, newServer(t, dashtest.Options{}))

	err := b.daemon.Update(t.Context(), false)

	if !errors.Is(err, command.ErrNoUpdater) {
		t.Errorf("Update() error = %v, want %v", err, command.ErrNoUpdater)
	}
}

func TestStatusSaysAutomaticUpdatesAreOffWhenTheConfigFileTurnsThemOff(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b, _ := newUpdatingBench(t, "0.1.0")
	b.daemon.Getenv = environment(map[string]string{})
	storeOptOut(t, b)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}

	if err := b.daemon.Status(t.Context()); err != nil {
		t.Fatalf("Status() failed: %v", err)
	}

	if got := b.out.String(); !strings.Contains(got, "Automatic updates are off") {
		t.Errorf("Status() output = %q, want automatic updates reported off", got)
	}
}

func TestStatusSaysWhetherAnInstalledServiceUpdatesItself(t *testing.T) {
	const installed = "The installed service checks for a newer release about every hour."
	const notInstalled = "Only an installed service updates itself; run `bench-daemon update` to update this binary."
	tests := []struct {
		name     string
		install  func(t *testing.T, b launchdBench)
		want     string
		unwanted string
	}{
		{
			name:     "headless",
			install:  func(t *testing.T, b launchdBench) { writeDaemon(t, b.launchDaemon) },
			want:     installed,
			unwanted: notInstalled,
		},
		{
			name:     "agent",
			install:  func(t *testing.T, b launchdBench) { writeUnit(t, b.launchAgent.UnitPath()) },
			want:     installed,
			unwanted: notInstalled,
		},
		{
			name:     "another account's headless service",
			install:  func(t *testing.T, b launchdBench) { writeDaemon(t, otherAccountsDaemon(b)) },
			want:     notInstalled,
			unwanted: "checks for a newer release about every hour",
		},
		{
			name:     "nothing installed",
			install:  func(t *testing.T, b launchdBench) {},
			want:     notInstalled,
			unwanted: "checks for a newer release about every hour",
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			b := newLaunchdBench(t, false)
			b.daemon.Updater = &selfupdate.Updater{Current: "0.1.0", StatePath: filepath.Join(t.TempDir(), "update-check.json")}
			b.pair(t)
			test.install(t, b)
			b.services.Failures = nil
			b.services.Outputs = map[string]string{"launchctl print": "{\n\tstate = running\n\tpid = 412\n}\n"}

			if err := b.daemon.Status(t.Context()); err != nil {
				t.Fatalf("Status() failed: %v", err)
			}

			got := b.out.String()
			if !strings.Contains(got, test.want) {
				t.Errorf("Status() output = %q, want %q", got, test.want)
			}
			if strings.Contains(got, test.unwanted) {
				t.Errorf("Status() output = %q, want no %q", got, test.unwanted)
			}
		})
	}
}

func TestUpdateCommandWorksOnAnUnpairedBench(t *testing.T) {
	b, binary := newUpdatingBench(t, "0.1.0")
	storeOptOut(t, b)

	if err := b.daemon.Execute(t.Context(), []string{"update"}); err != nil {
		t.Fatalf("update failed: %v", err)
	}
	if got := readBinary(t, binary); got != latestBinary {
		t.Errorf("binary = %q, want %q", got, latestBinary)
	}
}
