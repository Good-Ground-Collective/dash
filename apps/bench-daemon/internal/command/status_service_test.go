package command_test

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/command"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
)

func pairedBenchWithServiceFile(t *testing.T, definition service.Definition) bench {
	t.Helper()

	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	if definition != nil {
		b.daemon.Service.Definition = definition
	}
	path := b.daemon.Service.Definition.UnitPath()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("create unit directory: %v", err)
	}
	if err := os.WriteFile(path, []byte("unit\n"), 0o644); err != nil {
		t.Fatalf("write unit: %v", err)
	}
	b.out.Reset()
	return b
}

func TestStatusFailsWhenTheServiceIsInstalledButNotRunning(t *testing.T) {
	environment := func(dir string) service.Environment {
		return service.Environment{Executable: "/bin/bench-daemon", Home: dir, ConfigDir: filepath.Join(dir, "config"), Username: "bench", UID: "501"}
	}
	tests := []struct {
		name       string
		definition func(dir string) service.Definition
		fake       func(*bench)
	}{
		{
			name:       "systemd inactive",
			definition: func(dir string) service.Definition { return service.Systemd{Environment: environment(dir)} },
			fake: func(b *bench) {
				b.services.Failures = map[string]error{"is-active": errors.New("exit status 3")}
			},
		},
		{
			name:       "launchd loaded but not running",
			definition: func(dir string) service.Definition { return service.Launchd{Environment: environment(dir)} },
			fake: func(b *bench) {
				b.services.Outputs = map[string]string{"launchctl print": "{\n\tstate = not running\n}\n"}
			},
		},
		{
			name:       "launchd not loaded",
			definition: func(dir string) service.Definition { return service.Launchd{Environment: environment(dir)} },
			fake: func(b *bench) {
				b.services.Failures = map[string]error{"launchctl print": errors.New("exit status 113")}
			},
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			dir := t.TempDir()
			b := pairedBenchWithServiceFile(t, test.definition(dir))
			test.fake(&b)

			err := b.daemon.Status(t.Context())

			if !errors.Is(err, command.ErrServiceNotRunning) {
				t.Errorf("Status() error = %v, want %v", err, command.ErrServiceNotRunning)
			}
			if got := b.out.String(); !strings.Contains(got, "installed but not running") || !strings.Contains(got, "bench-daemon install") {
				t.Errorf("Status() output = %q, want it to say the service is not running and how to start it", got)
			}
		})
	}
}

func TestStatusSucceedsWhenTheLaunchdAgentRuns(t *testing.T) {
	dir := t.TempDir()
	b := pairedBenchWithServiceFile(t, service.Launchd{Environment: service.Environment{Home: dir, UID: "501"}})
	b.services.Outputs = map[string]string{"launchctl print": "{\n\tstate = running\n\tpid = 99\n}\n"}

	if err := b.daemon.Status(t.Context()); err != nil {
		t.Fatalf("Status() failed: %v", err)
	}
	if strings.Contains(b.out.String(), "not running") {
		t.Errorf("Status() output = %q, want no not-running warning", b.out.String())
	}
}
