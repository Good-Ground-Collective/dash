package toolchain_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain/toolchaintest"
)

func goodVersions() map[string]string {
	return map[string]string{"node": "v24.15.0\n", "claude": "2.1.0 (Claude Code)\n", "git": "git version 2.50.1 (Apple Git-155)\n"}
}

func TestParseVersion(t *testing.T) {
	tests := []struct {
		printed string
		want    string
	}{
		{"v24.15.0\n", "24.15.0"},
		{"git version 2.50.1 (Apple Git-155)", "2.50.1"},
		{"2.1.0 (Claude Code)", "2.1.0"},
		{"git version 2.17", "2.17"},
		{"no digits here", ""},
	}
	for _, test := range tests {
		t.Run(test.printed, func(t *testing.T) {
			got, err := toolchain.ParseVersion(test.printed)

			if got != test.want {
				t.Errorf("ParseVersion(%q) = %q, want %q", test.printed, got, test.want)
			}
			if (err != nil) != (test.want == "") {
				t.Errorf("ParseVersion(%q) error = %v, want an error only when there is no version", test.printed, err)
			}
		})
	}
}

func TestResolveRecordsAbsolutePathsAndVersions(t *testing.T) {
	runner := toolchaintest.Installed(t, goodVersions())
	now := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)

	got, problems := toolchain.Resolve(t.Context(), runner, now)

	if len(problems) != 0 {
		t.Fatalf("Resolve() problems = %v, want none", problems)
	}
	want := toolchain.Record{
		Tasks:     true,
		Node:      toolchain.Tool{Path: runner.Paths["node"], Version: "24.15.0"},
		Claude:    toolchain.Tool{Path: runner.Paths["claude"], Version: "2.1.0"},
		Git:       toolchain.Tool{Path: runner.Paths["git"], Version: "2.50.1"},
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
			_, problems := toolchain.Resolve(t.Context(), toolchaintest.Installed(t, test.versions), time.Time{})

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
	runner := toolchaintest.Installed(t, goodVersions())
	record, _ := toolchain.Resolve(t.Context(), runner, time.Time{})

	got := toolchain.Recheck(t.Context(), runner, record)

	if !got.Ready || got.Reason != "" {
		t.Errorf("Recheck() = ready %v, reason %q, want ready", got.Ready, got.Reason)
	}
}

func TestRecheckNamesAToolThatWentMissing(t *testing.T) {
	runner := toolchaintest.Installed(t, goodVersions())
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
	runner := toolchaintest.Installed(t, goodVersions())
	record, _ := toolchain.Resolve(t.Context(), runner, time.Time{})
	runner.Versions["git"] = "git version 2.10.0"

	got := toolchain.Recheck(t.Context(), runner, record)

	if got.Ready || !strings.Contains(got.Reason, "Git 2.10.0 is too old") {
		t.Errorf("Recheck() = ready %v, reason %q, want not ready for old git", got.Ready, got.Reason)
	}
}

func TestRecheckIsNeverReadyWithTasksOff(t *testing.T) {
	got := toolchain.Recheck(t.Context(), toolchaintest.Runner{}, toolchain.Record{})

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

// writeNpmStyleClaude writes a claude that, like an npm-installed one, runs
// only when node is the first node found on its PATH.
func writeNpmStyleClaude(t *testing.T, dir, node string) string {
	t.Helper()
	return scriptTool(t, dir, "claude", `[ "$(command -v node)" = "`+node+`" ] || exit 1
echo "2.1.0 (Claude Code)"`)
}

func TestRecheckRunsEveryToolWithTheRecordedDirectoriesFirstOnPath(t *testing.T) {
	nodeDir, claudeDir, gitDir, configDir := t.TempDir(), t.TempDir(), t.TempDir(), t.TempDir()
	node := scriptTool(t, nodeDir, "node", `echo v24.15.0`)
	claude := writeNpmStyleClaude(t, claudeDir, node)
	git := scriptTool(t, gitDir, "git", `echo git version 2.50.1`)
	store := toolchain.NewStore(configDir)
	record := toolchain.Record{
		Tasks:  true,
		Node:   toolchain.Tool{Path: node},
		Claude: toolchain.Tool{Path: claude},
		Git:    toolchain.Tool{Path: git},
	}
	if err := store.Save(record); err != nil {
		t.Fatal(err)
	}
	exec := harness.ExecRunner{Path: "/usr/bin:/bin"}
	checker := toolchain.Checker{
		Store:  store,
		Runner: exec,
		RunnerWith: func(dirs []string) toolchain.Runner {
			return exec.WithDirs(dirs...)
		},
	}

	got := checker.Status(t.Context())

	if !got.Ready {
		t.Errorf("Status() = ready %v, reason %q, want ready with node only in its recorded directory", got.Ready, got.Reason)
	}
}

// fnmTools lays out node behind a fnm per-shell symlink, as fnm does, with
// claude and git as plain files, and answers the runner that finds them and
// the real node the symlink points to.
func fnmTools(t *testing.T) (runner toolchaintest.Runner, shellDir, realNode string) {
	t.Helper()
	root := t.TempDir()
	realNode = filepath.Join(root, "node-versions", "v24.15.0", "installation", "bin", "node")
	if err := os.MkdirAll(filepath.Dir(realNode), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(realNode, nil, 0o755); err != nil {
		t.Fatal(err)
	}
	shellDir = filepath.Join(root, "fnm_multishells", "123_456")
	if err := os.MkdirAll(filepath.Join(shellDir, "bin"), 0o755); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(shellDir, "bin", "node")
	if err := os.Symlink(realNode, link); err != nil {
		t.Fatal(err)
	}
	runner = toolchaintest.Installed(t, map[string]string{"claude": "2.1.0", "git": "git version 2.50.1"})
	runner.Paths["node"] = link
	runner.Versions["node"] = "v24.15.0"
	return runner, filepath.Dir(shellDir), realNode
}

func TestResolveRecordsAFnmShellsNodeAsTheVersionItPointsTo(t *testing.T) {
	runner, multishells, realNode := fnmTools(t)
	want, err := filepath.EvalSymlinks(realNode)
	if err != nil {
		t.Fatal(err)
	}

	record, problems := toolchain.Resolve(t.Context(), runner, time.Time{})

	if len(problems) != 0 {
		t.Fatalf("Resolve() problems = %v, want none", problems)
	}
	if record.Node.Path != want {
		t.Errorf("recorded node path = %q, want the symlink target %q", record.Node.Path, want)
	}
	if record.Claude.Path != runner.Paths["claude"] {
		t.Errorf("recorded claude path = %q, want it as found, %q", record.Claude.Path, runner.Paths["claude"])
	}
	if err := os.RemoveAll(multishells); err != nil {
		t.Fatal(err)
	}
	if got := toolchain.Recheck(t.Context(), runner, record); !got.Ready {
		t.Errorf("Recheck() after the shell's directory went = ready %v, reason %q, want ready", got.Ready, got.Reason)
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
