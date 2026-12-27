package harness_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

func finderWith(t *testing.T, printed map[string]string) harness.Finder {
	t.Helper()

	dir := t.TempDir()
	for program, output := range printed {
		writeProgram(t, dir, program, "printf '%s\\n' '"+output+"'")
	}
	return harness.Finder{Runner: harness.ExecRunner{Dirs: []string{dir}}}
}

func TestFindReportsOnlyTheHarnessesInstalled(t *testing.T) {
	finder := finderWith(t, map[string]string{
		"claude": "2.0.5 (Claude Code)",
		"codex":  "codex-cli 0.46.0",
	})

	got, err := finder.Find(t.Context())
	if err != nil {
		t.Fatalf("Find() failed: %v", err)
	}

	want := []standards.BenchHarnessesV1PayloadHarnessesElem{
		{ID: "claude-code", Version: "2.0.5"},
		{ID: "codex", Version: "0.46.0"},
	}
	if diff := cmp.Diff(want, got.Harnesses); diff != "" {
		t.Errorf("Find() harnesses (-want +got):\n%s", diff)
	}
}

func TestFindAnswersAnEmptyListWhenNothingIsInstalled(t *testing.T) {
	got, err := finderWith(t, nil).Find(t.Context())
	if err != nil {
		t.Fatalf("Find() failed: %v", err)
	}

	if got.Harnesses == nil || len(got.Harnesses) != 0 {
		t.Errorf("Find() harnesses = %#v, want an empty non-nil list", got.Harnesses)
	}
}

func TestFindLeavesOutAHarnessWithNoReadableVersion(t *testing.T) {
	finder := finderWith(t, map[string]string{"claude": "usage: claude [options]", "codex": "0.1.0"})

	got, err := finder.Find(t.Context())
	if err != nil {
		t.Fatalf("Find() failed: %v", err)
	}

	want := []standards.BenchHarnessesV1PayloadHarnessesElem{{ID: "codex", Version: "0.1.0"}}
	if diff := cmp.Diff(want, got.Harnesses); diff != "" {
		t.Errorf("Find() harnesses (-want +got):\n%s", diff)
	}
}

// The limit also has to cover starting the healthy command, which a busy machine
// can delay for many seconds. It is above the ten seconds Finder allows by
// default, so the elapsed time shows that the limit given is the one used.
func TestFindGivesEachCommandAShortTimeAndMovesOn(t *testing.T) {
	finder := finderWith(t, map[string]string{"codex": "0.1.0"})
	writeProgram(t, finder.Runner.Dirs[0], "claude", "exec /bin/sleep 300")
	finder.Timeout = 30 * time.Second

	started := time.Now()
	got, err := finder.Find(t.Context())
	if err != nil {
		t.Fatalf("Find() failed: %v", err)
	}

	want := []standards.BenchHarnessesV1PayloadHarnessesElem{{ID: "codex", Version: "0.1.0"}}
	if diff := cmp.Diff(want, got.Harnesses); diff != "" {
		t.Errorf("Find() harnesses with a hung command (-want +got):\n%s", diff)
	}
	if took := time.Since(started); took < finder.Timeout || took > 2*time.Minute {
		t.Errorf("Find() took %v with a hung command, want it bounded by the %v timeout", took, finder.Timeout)
	}
}

func TestFindStopsWhenTold(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()

	if _, err := finderWith(t, nil).Find(ctx); !errors.Is(err, context.Canceled) {
		t.Errorf("Find() after cancel = %v, want context.Canceled", err)
	}
}

func TestFindRunsOnlyTheFixedCommands(t *testing.T) {
	dir := t.TempDir()
	log := filepath.Join(dir, "invocations.log")
	for _, known := range harness.Allowlist() {
		writeProgram(t, dir, known.Program, `echo "${0##*/}[$*]" >> `+log)
	}
	finder := harness.Finder{Runner: harness.ExecRunner{Dirs: []string{dir}}}

	if _, err := finder.Find(t.Context()); err != nil {
		t.Fatalf("Find() failed: %v", err)
	}

	recorded, err := os.ReadFile(log)
	if err != nil {
		t.Fatalf("read the invocation log: %v", err)
	}
	want := []string{
		"claude[--version]", "codex[--version]", "gemini[--version]", "cursor-agent[--version]",
		"opencode[--version]", "aider[--version]", "copilot[--version]",
	}
	if diff := cmp.Diff(want, strings.Fields(string(recorded))); diff != "" {
		t.Errorf("commands run (-want +got):\n%s", diff)
	}
}

func TestAllowlistIdsFitTheMessage(t *testing.T) {
	id := regexp.MustCompile(`^[a-z][a-z0-9]*([.-][a-z0-9]+)*$`)
	seen := map[string]bool{}

	for _, known := range harness.Allowlist() {
		if !id.MatchString(known.ID) || len(known.ID) > 64 {
			t.Errorf("harness id %q does not fit the schema", known.ID)
		}
		if seen[known.ID] {
			t.Errorf("harness id %q is listed twice", known.ID)
		}
		seen[known.ID] = true
	}
}

func TestParseVersion(t *testing.T) {
	tests := []struct {
		printed string
		want    string
		ok      bool
	}{
		{"2.0.5 (Claude Code)", "2.0.5", true},
		{"codex-cli 0.46.0", "0.46.0", true},
		{"aider 0.86.1\n", "0.86.1", true},
		{"2025.10.02-abc123def", "2025.10.02-abc123def", true},
		{"1.4.0-beta.2+build5 extra words", "1.4.0-beta.2+build5", true},
		{"v3.1.4", "3.1.4", true},
		{"", "", false},
		{"no digits here", "", false},
		{"build 7", "", false},
		{"9.9.9-" + strings.Repeat("a", 120), "", false},
	}
	for _, test := range tests {
		got, ok := harness.ParseVersion(test.printed)
		if got != test.want || ok != test.ok {
			t.Errorf("ParseVersion(%q) = (%q, %v), want (%q, %v)", test.printed, got, ok, test.want, test.ok)
		}
	}
}

func writeProgram(t *testing.T, dir, name, script string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, name), []byte("#!/bin/sh\n"+script+"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
}

func TestExecRunnerRunsAProgramFoundInADirectory(t *testing.T) {
	dir := t.TempDir()
	writeProgram(t, dir, "tool", `echo "tool $1 7.8.9"`)

	got, err := harness.ExecRunner{Path: "/nonexistent", Dirs: []string{dir}}.Run(t.Context(), "tool", "--version")
	if err != nil {
		t.Fatalf("Run() failed: %v", err)
	}

	if want := "tool --version 7.8.9\n"; got != want {
		t.Errorf("Run() = %q, want %q", got, want)
	}
}

func TestExecRunnerReadsAVersionPrintedToStandardError(t *testing.T) {
	dir := t.TempDir()
	writeProgram(t, dir, "tool", `echo "1.2.3" >&2`)

	got, err := harness.ExecRunner{Dirs: []string{dir}}.Run(t.Context(), "tool")
	if err != nil {
		t.Fatalf("Run() failed: %v", err)
	}

	if want := "1.2.3\n"; got != want {
		t.Errorf("Run() = %q, want %q", got, want)
	}
}

func TestExecRunnerDoesNotInterpretTheProgramNameAsAShell(t *testing.T) {
	_, err := harness.ExecRunner{Dirs: []string{t.TempDir()}}.Run(t.Context(), "tool; echo hacked")

	if !errors.Is(err, harness.ErrNotInstalled) {
		t.Errorf("Run() = %v, want ErrNotInstalled", err)
	}
}

func TestExecRunnerReportsAProgramThatIsNotInstalled(t *testing.T) {
	_, err := harness.ExecRunner{Path: t.TempDir()}.Run(t.Context(), "missing")

	if !errors.Is(err, harness.ErrNotInstalled) {
		t.Errorf("Run() = %v, want ErrNotInstalled", err)
	}
}

func TestExecRunnerReportsAProgramThatFails(t *testing.T) {
	dir := t.TempDir()
	writeProgram(t, dir, "tool", `exit 3`)

	if _, err := (harness.ExecRunner{Dirs: []string{dir}}).Run(t.Context(), "tool"); err == nil {
		t.Error("Run() of a failing program succeeded, want an error")
	}
}

func TestExecRunnerStopsAProgramThatDoesNotFinish(t *testing.T) {
	dir := t.TempDir()
	writeProgram(t, dir, "tool", `sleep 30`)
	ctx, cancel := context.WithTimeout(t.Context(), 100*time.Millisecond)
	defer cancel()

	started := time.Now()
	_, err := harness.ExecRunner{Dirs: []string{dir}}.Run(ctx, "tool")

	if err == nil {
		t.Error("Run() of a program that never finishes succeeded, want an error")
	}
	if took := time.Since(started); took > 10*time.Second {
		t.Errorf("Run() took %v to stop a hung program", took)
	}
}

func TestExecRunnerKeepsOnlyTheStartOfLongOutput(t *testing.T) {
	dir := t.TempDir()
	writeProgram(t, dir, "tool", `i=0; while [ $i -lt 2000 ]; do echo "line number $i of the output"; i=$((i+1)); done`)

	got, err := harness.ExecRunner{Dirs: []string{dir}}.Run(t.Context(), "tool")
	if err != nil {
		t.Fatalf("Run() failed: %v", err)
	}

	if len(got) != 4096 {
		t.Errorf("Run() kept %d bytes, want 4096", len(got))
	}
}

func TestUserInstallDirsAreUnderHome(t *testing.T) {
	dirs := harness.UserInstallDirs("/home/me")

	if !slices.Contains(dirs, "/home/me/.local/bin") || !slices.Contains(dirs, "/opt/homebrew/bin") {
		t.Errorf("UserInstallDirs(/home/me) = %v, want ~/.local/bin and /opt/homebrew/bin among them", dirs)
	}
}

func TestExecRunnerRunsAnAbsolutePathWithoutSearching(t *testing.T) {
	dir := t.TempDir()
	writeProgram(t, dir, "tool", "echo 1.2.3")

	got, err := harness.ExecRunner{Path: "/nonexistent"}.Run(t.Context(), filepath.Join(dir, "tool"))

	if err != nil || strings.TrimSpace(got) != "1.2.3" {
		t.Errorf("Run(absolute path) = %q, %v, want 1.2.3", got, err)
	}
}

func TestExecRunnerReportsAnAbsolutePathThatIsGone(t *testing.T) {
	_, err := harness.ExecRunner{}.Run(t.Context(), filepath.Join(t.TempDir(), "gone"))

	if !errors.Is(err, harness.ErrNotInstalled) {
		t.Errorf("Run(missing absolute path) error = %v, want %v", err, harness.ErrNotInstalled)
	}
}

func TestExecRunnerWithDirsPutsThemFirstOnTheChildsPath(t *testing.T) {
	dir, extra := t.TempDir(), t.TempDir()
	writeProgram(t, dir, "tool", `echo "$PATH"`)

	got, err := harness.ExecRunner{Path: "/usr/bin", Dirs: []string{"/last"}}.WithDirs(extra).Run(t.Context(), filepath.Join(dir, "tool"))
	if err != nil {
		t.Fatalf("Run() failed: %v", err)
	}

	if want := extra + ":/usr/bin:/last\n"; got != want {
		t.Errorf("child PATH = %q, want %q", got, want)
	}
}
