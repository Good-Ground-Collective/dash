package toolchain_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

var errNotFound = errors.New("not found")

// fakeRunner locates and runs programs from a table, so no real tool runs.
type fakeRunner struct {
	paths    map[string]string
	versions map[string]string
}

func (f fakeRunner) Locate(program string) (string, error) {
	if path, ok := f.paths[program]; ok {
		return path, nil
	}
	return "", errNotFound
}

func (f fakeRunner) WithDirs(...string) toolchain.Runner { return f }

func (f fakeRunner) Run(_ context.Context, program string, _ ...string) (string, error) {
	if printed, ok := f.versions[program]; ok {
		return printed, nil
	}
	return "", errNotFound
}

// installedTools makes real empty files for the tools and a runner that
// prints the given versions for them.
func installedTools(t *testing.T, versions map[string]string) fakeRunner {
	t.Helper()
	dir := t.TempDir()
	runner := fakeRunner{paths: map[string]string{}, versions: map[string]string{}}
	for program, printed := range versions {
		path := filepath.Join(dir, program)
		if err := os.WriteFile(path, nil, 0o755); err != nil {
			t.Fatalf("write %s: %v", path, err)
		}
		runner.paths[program] = path
		runner.versions[path] = printed
	}
	return runner
}

func goodVersions() map[string]string {
	return map[string]string{"node": "v24.15.0\n", "claude": "2.1.0 (Claude Code)\n", "git": "git version 2.50.1 (Apple Git-155)\n"}
}

func TestParseVersion(t *testing.T) {
	tests := map[string]string{
		"v24.15.0\n":                         "24.15.0",
		"git version 2.50.1 (Apple Git-155)": "2.50.1",
		"2.1.0 (Claude Code)":                "2.1.0",
		"git version 2.17":                   "2.17",
	}
	for printed, want := range tests {
		got, err := toolchain.ParseVersion(printed)
		if err != nil || got != want {
			t.Errorf("ParseVersion(%q) = %q, %v, want %q", printed, got, err, want)
		}
	}
	if _, err := toolchain.ParseVersion("no digits here"); err == nil {
		t.Error("ParseVersion(no digits here) succeeded, want an error")
	}
}

func TestResolveRecordsAbsolutePathsAndVersions(t *testing.T) {
	runner := installedTools(t, goodVersions())
	now := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)

	got, problems := toolchain.Resolve(t.Context(), runner, now)

	if len(problems) != 0 {
		t.Fatalf("Resolve() problems = %v, want none", problems)
	}
	want := toolchain.Record{
		Tasks:     true,
		Node:      toolchain.Tool{Path: runner.paths["node"], Version: "24.15.0"},
		Claude:    toolchain.Tool{Path: runner.paths["claude"], Version: "2.1.0"},
		Git:       toolchain.Tool{Path: runner.paths["git"], Version: "2.50.1"},
		CheckedAt: now,
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("Resolve() record (-want +got):\n%s", diff)
	}
}

func TestResolveNamesEveryMissingOrOldTool(t *testing.T) {
	tests := []struct {
		name     string
		versions map[string]string
		want     []string
	}{
		{"node missing", map[string]string{"claude": "2.1.0", "git": "git version 2.50.1"}, []string{"Node is missing: install Node 20 or later, or run install with --no-tasks"}},
		{"all missing", map[string]string{}, []string{"Node is missing", "Claude is missing", "Git is missing"}},
		{"node too old", map[string]string{"node": "v18.19.0", "claude": "2.1.0", "git": "git version 2.50.1"}, []string{"Node 18.19.0 is too old"}},
		{"git too old", map[string]string{"node": "v20.0.0", "claude": "2.1.0", "git": "git version 2.16.9"}, []string{"Git 2.16.9 is too old"}},
		{"git at the minimum", map[string]string{"node": "v20.0.0", "claude": "2.1.0", "git": "git version 2.17.0"}, nil},
		{"no version printed", map[string]string{"node": "garbage", "claude": "2.1.0", "git": "git version 2.50.1"}, []string{"Node at "}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			_, problems := toolchain.Resolve(t.Context(), installedTools(t, test.versions), time.Time{})

			if len(problems) != len(test.want) {
				t.Fatalf("Resolve() problems = %v, want %d matching %q", problems, len(test.want), test.want)
			}
			for n, want := range test.want {
				if !strings.Contains(problems[n].Message, want) {
					t.Errorf("Resolve() problem %d = %q, want it to contain %q", n, problems[n].Message, want)
				}
			}
		})
	}
}

func TestRecheckIsReadyWhenEveryToolStillRuns(t *testing.T) {
	runner := installedTools(t, goodVersions())
	record, _ := toolchain.Resolve(t.Context(), runner, time.Time{})

	got := toolchain.Recheck(t.Context(), runner, record)

	if !got.Ready || got.Reason != "" {
		t.Errorf("Recheck() = ready %v, reason %q, want ready", got.Ready, got.Reason)
	}
}

func TestRecheckNamesAToolThatWentMissing(t *testing.T) {
	runner := installedTools(t, goodVersions())
	record, _ := toolchain.Resolve(t.Context(), runner, time.Time{})
	if err := os.Remove(record.Node.Path); err != nil {
		t.Fatal(err)
	}

	got := toolchain.Recheck(t.Context(), runner, record)

	if got.Ready || !strings.Contains(got.Reason, "Node is missing") || !strings.Contains(got.Reason, record.Node.Path) {
		t.Errorf("Recheck() = ready %v, reason %q, want not ready naming Node and its path", got.Ready, got.Reason)
	}
}

func TestRecheckReportsAToolThatBecameTooOld(t *testing.T) {
	runner := installedTools(t, goodVersions())
	record, _ := toolchain.Resolve(t.Context(), runner, time.Time{})
	runner.versions[record.Git.Path] = "git version 2.10.0"

	got := toolchain.Recheck(t.Context(), runner, record)

	if got.Ready || !strings.Contains(got.Reason, "Git 2.10.0 is too old") {
		t.Errorf("Recheck() = ready %v, reason %q, want not ready for old git", got.Ready, got.Reason)
	}
}

func TestRecheckIsNeverReadyWithTasksOff(t *testing.T) {
	got := toolchain.Recheck(t.Context(), fakeRunner{}, toolchain.Record{})

	if got.Ready || !strings.Contains(got.Reason, "--no-tasks") {
		t.Errorf("Recheck() = ready %v, reason %q, want not ready and mention of --no-tasks", got.Ready, got.Reason)
	}
}

// scriptTool writes an executable shell script named name in dir.
func scriptTool(t *testing.T, dir, name, script string) string {
	t.Helper()
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, []byte("#!/bin/sh\n"+script+"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestRecheckRunsEveryToolWithTheRecordedDirectoriesFirstOnPath(t *testing.T) {
	nodeDir, claudeDir, gitDir := t.TempDir(), t.TempDir(), t.TempDir()
	node := scriptTool(t, nodeDir, "node", `echo v24.15.0`)
	// Like an npm-installed claude, it works only when node is found on PATH.
	claude := scriptTool(t, claudeDir, "claude", `[ "$(command -v node)" = "`+node+`" ] || exit 1
echo "2.1.0 (Claude Code)"`)
	git := scriptTool(t, gitDir, "git", `echo git version 2.50.1`)
	record := toolchain.Record{
		Tasks:  true,
		Node:   toolchain.Tool{Path: node},
		Claude: toolchain.Tool{Path: claude},
		Git:    toolchain.Tool{Path: git},
	}

	got := toolchain.Recheck(t.Context(), harness.ExecRunner{Path: "/usr/bin:/bin"}, record)

	if !got.Ready {
		t.Errorf("Recheck() = ready %v, reason %q, want ready with node only in its recorded directory", got.Ready, got.Reason)
	}
}

func TestRecordDirsAreNodeClaudeAndGitDirectoriesWithoutRepeats(t *testing.T) {
	record := toolchain.Record{
		Node:   toolchain.Tool{Path: "/n/bin/node"},
		Claude: toolchain.Tool{Path: "/n/bin/claude"},
		Git:    toolchain.Tool{Path: "/usr/bin/git"},
	}

	got := record.Dirs()

	if diff := cmp.Diff([]string{"/n/bin", "/usr/bin"}, got); diff != "" {
		t.Errorf("Dirs() mismatch (-want +got):\n%s", diff)
	}
}
