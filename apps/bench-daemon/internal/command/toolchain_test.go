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
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

var errNoSuchTool = errors.New("no such tool")

type fakeTools struct {
	paths    map[string]string
	versions map[string]string
}

func (f fakeTools) Locate(program string) (string, error) {
	if path, ok := f.paths[program]; ok {
		return path, nil
	}
	return "", errNoSuchTool
}

func (f fakeTools) WithDirs(...string) toolchain.Runner { return f }

func (f fakeTools) Run(_ context.Context, program string, _ ...string) (string, error) {
	if printed, ok := f.versions[program]; ok {
		return printed, nil
	}
	return "", errNoSuchTool
}

func toolsOnPath(t *testing.T, versions map[string]string) fakeTools {
	t.Helper()
	dir := t.TempDir()
	tools := fakeTools{paths: map[string]string{}, versions: map[string]string{}}
	for program, printed := range versions {
		path := filepath.Join(dir, program)
		if err := os.WriteFile(path, nil, 0o755); err != nil {
			t.Fatal(err)
		}
		tools.paths[program] = path
		tools.versions[path] = printed
	}
	return tools
}

func allTools() map[string]string {
	return map[string]string{"node": "v24.15.0", "claude": "2.1.0 (Claude Code)", "git": "git version 2.50.1 (Apple Git-155)"}
}

func pairedWithTools(t *testing.T, tools fakeTools) bench {
	t.Helper()
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	b.daemon.Toolchain = &toolchain.Checker{Store: toolchain.NewStore(filepath.Join(b.dir, "config")), Runner: tools}
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	b.out.Reset()
	return b
}

func TestInstallRecordsTheToolchainAndInstalls(t *testing.T) {
	tools := toolsOnPath(t, allTools())
	b := pairedWithTools(t, tools)

	if err := b.daemon.Execute(t.Context(), []string{"install"}); err != nil {
		t.Fatalf("Execute(install) failed: %v", err)
	}

	record, err := b.daemon.Toolchain.Store.Load()
	if err != nil {
		t.Fatalf("Load() failed: %v", err)
	}
	if !record.Tasks || record.Node.Path != tools.paths["node"] || record.Node.Version != "24.15.0" ||
		record.Claude.Path != tools.paths["claude"] || record.Claude.Version != "2.1.0" ||
		record.Git.Path != tools.paths["git"] || record.Git.Version != "2.50.1" {
		t.Errorf("recorded toolchain = %+v, want the three tools' absolute paths and versions", record)
	}
	if !b.daemon.Service.Installed() {
		t.Error("install did not write the service file")
	}
}

func TestInstallStampsTheToolchainWithTheDaemonClock(t *testing.T) {
	b := pairedWithTools(t, toolsOnPath(t, allTools()))
	fixed := time.Date(2026, 3, 4, 5, 6, 7, 0, time.UTC)
	b.daemon.Clock = func() time.Time { return fixed }

	if err := b.daemon.Execute(t.Context(), []string{"install"}); err != nil {
		t.Fatalf("Execute(install) failed: %v", err)
	}

	record, err := b.daemon.Toolchain.Store.Load()
	if err != nil {
		t.Fatalf("Load() failed: %v", err)
	}
	if !record.CheckedAt.Equal(fixed) {
		t.Errorf("CheckedAt = %v, want %v", record.CheckedAt, fixed)
	}
}

func TestInstallFailsNamingEachMissingToolBeforeInstalling(t *testing.T) {
	b := pairedWithTools(t, toolsOnPath(t, map[string]string{"git": "git version 2.50.1"}))

	err := b.daemon.Execute(t.Context(), []string{"install"})

	if !errors.Is(err, command.ErrToolchain) {
		t.Fatalf("Execute(install) error = %v, want %v", err, command.ErrToolchain)
	}
	for _, want := range []string{"Node is missing: install Node 20 or later, or run install with --no-tasks", "Claude is missing"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("Execute(install) error = %q, want it to contain %q", err, want)
		}
	}
	combined := b.out.String() + err.Error()
	for _, tool := range []string{"Node is missing", "Claude is missing"} {
		if got := strings.Count(combined, tool); got != 1 {
			t.Errorf("install output and error name %q %d times, want once: %q", tool, got, combined)
		}
	}
	if b.daemon.Service.Installed() || len(b.services.Commands()) != 0 {
		t.Errorf("install touched the service: installed=%v commands=%q", b.daemon.Service.Installed(), b.services.Commands())
	}
	if _, loadErr := b.daemon.Toolchain.Store.Load(); !errors.Is(loadErr, toolchain.ErrNotRecorded) {
		t.Errorf("a failed install recorded a toolchain: %v", loadErr)
	}
}

func TestInstallFailsForOldNodeAndGitNamingTheVersions(t *testing.T) {
	versions := allTools()
	versions["node"] = "v18.20.1"
	versions["git"] = "git version 2.16.0"
	b := pairedWithTools(t, toolsOnPath(t, versions))

	err := b.daemon.Execute(t.Context(), []string{"install"})

	if !errors.Is(err, command.ErrToolchain) || !strings.Contains(err.Error(), "Node 18.20.1 is too old") || !strings.Contains(err.Error(), "Git 2.16.0 is too old") {
		t.Errorf("Execute(install) error = %v, want both old versions named", err)
	}
	combined := b.out.String() + err.Error()
	for _, tool := range []string{"Node 18.20.1 is too old", "Git 2.16.0 is too old"} {
		if got := strings.Count(combined, tool); got != 1 {
			t.Errorf("install output and error name %q %d times, want once: %q", tool, got, combined)
		}
	}
}

func TestInstallDryRunReportsMissingToolsAndWritesNothing(t *testing.T) {
	b := pairedWithTools(t, toolsOnPath(t, map[string]string{}))

	err := b.daemon.Execute(t.Context(), []string{"install", "--dry-run"})

	if !errors.Is(err, command.ErrToolchain) {
		t.Errorf("Execute(install --dry-run) error = %v, want %v", err, command.ErrToolchain)
	}
	if combined := b.out.String() + err.Error(); strings.Count(combined, "Node is missing") != 1 {
		t.Errorf("dry run output = %q, want it to report the missing Node exactly once", combined)
	}
}

func TestInstallDryRunWithToolsRecordsNothing(t *testing.T) {
	b := pairedWithTools(t, toolsOnPath(t, allTools()))

	if err := b.daemon.Execute(t.Context(), []string{"install", "--dry-run"}); err != nil {
		t.Fatalf("Execute(install --dry-run) failed: %v", err)
	}

	if _, err := os.Stat(b.daemon.Toolchain.Store.Path); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("dry run wrote the toolchain file: %v", err)
	}
	if !strings.Contains(b.out.String(), "Would write "+b.daemon.Toolchain.Store.Path) {
		t.Errorf("dry run output = %q, want it to say it would write the record", b.out.String())
	}
}

func TestInstallWithNoTasksSkipsTheCheckAndRecordsTasksFalse(t *testing.T) {
	b := pairedWithTools(t, toolsOnPath(t, map[string]string{}))

	if err := b.daemon.Execute(t.Context(), []string{"install", "--no-tasks"}); err != nil {
		t.Fatalf("Execute(install --no-tasks) failed: %v", err)
	}

	record, err := b.daemon.Toolchain.Store.Load()
	if err != nil || record.Tasks {
		t.Errorf("recorded toolchain = %+v, %v, want tasks false", record, err)
	}
	if !b.daemon.Service.Installed() {
		t.Error("install --no-tasks did not write the service file")
	}
	if status := b.daemon.Toolchain.Status(t.Context()); status.Ready {
		t.Error("a --no-tasks bench is ready for tasks, want it never to ask for work")
	}
}

func TestStatusPrintsTheTasksLine(t *testing.T) {
	tools := toolsOnPath(t, allTools())
	b := pairedWithTools(t, tools)
	if err := b.daemon.Execute(t.Context(), []string{"install"}); err != nil {
		t.Fatalf("Execute(install) failed: %v", err)
	}
	b.out.Reset()
	_ = b.daemon.Status(t.Context())
	if !strings.Contains(b.out.String(), "Tasks: ready\n") {
		t.Errorf("Status() output = %q, want Tasks: ready", b.out.String())
	}

	if err := os.Remove(tools.paths["node"]); err != nil {
		t.Fatal(err)
	}
	b.out.Reset()
	_ = b.daemon.Status(t.Context())
	if !strings.Contains(b.out.String(), "Tasks: not ready: Node is missing") {
		t.Errorf("Status() output = %q, want Tasks: not ready naming Node", b.out.String())
	}
}

func TestUsageListsNoTasks(t *testing.T) {
	if !strings.Contains(command.ErrUsage.Error(), "install [--headless] [--dry-run] [--no-tasks]") {
		t.Errorf("ErrUsage = %q, want it to list --no-tasks", command.ErrUsage)
	}
}
