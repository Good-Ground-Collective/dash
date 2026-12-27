package tasks_test

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

// fakeGit is a git script in a folder of its own, which prints what the test
// says, fails when told to and counts how often it ran.
type fakeGit struct {
	t   *testing.T
	dir string
}

const fakeGitScript = `#!/bin/sh
here=${0%/*}
echo ran >> "$here/calls"
if [ -f "$here/fail-once" ]; then /bin/rm "$here/fail-once"; exit 1; fi
if [ -f "$here/fail" ]; then exit 1; fi
if [ -f "$here/hang" ]; then exec /bin/sleep 30; fi
/bin/cat "$here/version"
`

func newFakeGit(t *testing.T, dir, printed string) fakeGit {
	t.Helper()

	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	git := fakeGit{t: t, dir: dir}
	git.write("git", fakeGitScript)
	if err := os.Chmod(git.path(), 0o700); err != nil {
		t.Fatal(err)
	}
	git.prints(printed)
	return git
}

func (g fakeGit) path() string { return filepath.Join(g.dir, "git") }

func (g fakeGit) write(name, content string) {
	g.t.Helper()

	if err := os.WriteFile(filepath.Join(g.dir, name), []byte(content), 0o600); err != nil {
		g.t.Fatal(err)
	}
}

func (g fakeGit) prints(printed string) { g.write("version", printed+"\n") }

func (g fakeGit) remove(name string) {
	g.t.Helper()

	if err := os.Remove(filepath.Join(g.dir, name)); err != nil {
		g.t.Fatal(err)
	}
}

func (g fakeGit) calls() int {
	g.t.Helper()

	raw, err := os.ReadFile(filepath.Join(g.dir, "calls"))
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		g.t.Fatal(err)
	}
	return strings.Count(string(raw), "ran")
}

// replace changes the script's modification time, as installing another git
// does.
func (g fakeGit) replace() {
	g.t.Helper()

	later := time.Now().Add(time.Hour)
	if err := os.Chtimes(g.path(), later, later); err != nil {
		g.t.Fatal(err)
	}
}

// gitCheck is a check of the runner PATH made of toolDirs and then path.
func gitCheck(clock *fakeClock, path string, toolDirs ...string) *tasks.GitCheck {
	return &tasks.GitCheck{
		Env:     staticEnv{tasks.Environment{ToolDirs: toolDirs}},
		Environ: func() []string { return []string{"PATH=" + path} },
		Clock:   clock.read,
	}
}

func wantBlocked(t *testing.T, check *tasks.GitCheck, wants ...string) {
	t.Helper()

	reason, blocked := check.Blocker(t.Context())
	if !blocked {
		t.Fatalf("Blocker() = %q, false; want blocked", reason)
	}
	for _, want := range append(wants, "git 2.31 or later") {
		if !strings.Contains(reason, want) {
			t.Errorf("Blocker() = %q, want it to hold %q", reason, want)
		}
	}
	if got := utf8.RuneCountInString(reason); got > 500 {
		t.Errorf("Blocker() reason is %d runes, want at most 500", got)
	}
}

func wantPass(t *testing.T, check *tasks.GitCheck) {
	t.Helper()

	if reason, blocked := check.Blocker(t.Context()); blocked || reason != "" {
		t.Errorf("Blocker() = %q, %v; want nothing blocked", reason, blocked)
	}
}

func newClock() *fakeClock { return &fakeClock{now: time.Now()} }

func TestGitCheckReadsTheVersionOfTheGitARunUses(t *testing.T) {
	cases := []struct {
		name    string
		printed string
		want    []string
	}{
		{name: "too old", printed: "git version 2.30.9", want: []string{"git 2.30.9 at "}},
		{name: "the oldest that will do", printed: "git version 2.31.0"},
		{name: "Apple git", printed: "git version 2.50.1 (Apple Git-155)"},
		{name: "a newer major", printed: "git version 3.0.0"},
		{name: "no version", printed: "xcrun: error: invalid active developer path", want: []string{"cannot be read"}},
		{name: "nothing", printed: "", want: []string{"cannot be read"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			git := newFakeGit(t, t.TempDir(), tc.printed)
			check := gitCheck(newClock(), git.dir)

			if tc.want == nil {
				wantPass(t, check)
				return
			}
			wantBlocked(t, check, append(tc.want, git.path())...)
		})
	}
}

func TestGitCheckBlocksWithoutAGit(t *testing.T) {
	relative := newFakeGit(t, filepath.Join(t.TempDir(), "bin"), "git version 2.50.1")
	t.Chdir(filepath.Dir(relative.dir))

	wantBlocked(t, gitCheck(newClock(), t.TempDir()), "there is no git")
	wantBlocked(t, gitCheck(newClock(), "bin:"), "there is no git")
}

// recordedBench is a toolchain record whose node, claude and git are each in a
// folder of their own.
type recordedBench struct {
	env    tasks.ToolchainEnv
	node   string
	claude string
	git    fakeGit
}

func newRecordedBench(t *testing.T) recordedBench {
	t.Helper()

	root := t.TempDir()
	b := recordedBench{
		node:   filepath.Join(root, "node"),
		claude: filepath.Join(root, "claude"),
		git:    newFakeGit(t, filepath.Join(root, "git"), "git version 2.50.1"),
		env:    tasks.ToolchainEnv{Store: toolchain.NewStore(t.TempDir())},
	}
	record := toolchain.Record{Tasks: true, Git: toolchain.Tool{Path: b.git.path()}}
	for dir, tool := range map[string]*toolchain.Tool{b.node: &record.Node, b.claude: &record.Claude} {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			t.Fatal(err)
		}
		tool.Path = filepath.Join(dir, filepath.Base(dir))
		if err := os.WriteFile(tool.Path, nil, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	if err := b.env.Store.Save(record); err != nil {
		t.Fatal(err)
	}
	return b
}

func (b recordedBench) check(path string) *tasks.GitCheck {
	return &tasks.GitCheck{Env: b.env, Environ: func() []string { return []string{"PATH=" + path} }}
}

func TestGitCheckFindsTheGitThatComesFirst(t *testing.T) {
	old := newFakeGit(t, t.TempDir(), "git version 2.30.0")

	t.Run("the recorded one, ahead of the PATH", func(t *testing.T) {
		wantPass(t, newRecordedBench(t).check(old.dir))
	})
	t.Run("one beside Node", func(t *testing.T) {
		b := newRecordedBench(t)
		beside := newFakeGit(t, b.node, "git version 2.30.0")
		wantBlocked(t, b.check(""), beside.path())
	})
	t.Run("another once the recorded one is gone", func(t *testing.T) {
		b := newRecordedBench(t)
		b.git.remove("git")
		wantBlocked(t, b.check(old.dir), old.path())
		wantBlocked(t, b.check(""), "there is no git")
	})
}

func TestGitCheckReadsThePATHOfABenchWithNoRecord(t *testing.T) {
	git := newFakeGit(t, t.TempDir(), "git version 2.30.0")
	env := tasks.ToolchainEnv{
		Store:  toolchain.NewStore(t.TempDir()),
		Locate: func(program string) (string, error) { return "/tools/" + program, nil },
	}

	wantBlocked(t, &tasks.GitCheck{Env: env, Environ: func() []string { return []string{"PATH=" + git.dir} }}, git.path())
}

func TestGitCheckBlocksWhenTheRecordCannotBeRead(t *testing.T) {
	env := tasks.ToolchainEnv{Store: toolchain.NewStore(t.TempDir())}
	if err := os.MkdirAll(filepath.Dir(env.Store.Path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(env.Store.Path, []byte("not a record"), 0o600); err != nil {
		t.Fatal(err)
	}

	reason, blocked := (&tasks.GitCheck{Env: env}).Blocker(t.Context())

	if !blocked || !strings.Contains(reason, "toolchain record cannot be read") || strings.Contains(reason, "not a record") {
		t.Errorf("Blocker() = %q, %v; want blocked by the record, quoting nothing of it", reason, blocked)
	}
}

func TestGitCheckReadsTheGitBesideFlightRulesThatAMissionWouldRun(t *testing.T) {
	recent := newFakeGit(t, t.TempDir(), "git version 2.50.1")
	beside := newFakeGit(t, t.TempDir(), "git version 2.30.0")
	check := gitCheck(newClock(), recent.dir)
	check.Env = staticEnv{tasks.Environment{FlightRulesPath: filepath.Join(beside.dir, "flight-rules")}}

	wantBlocked(t, check, beside.path())
}

func TestGitCheckRemembersAPassAndNeverABlock(t *testing.T) {
	clock := newClock()
	git := newFakeGit(t, t.TempDir(), "git version 2.50.1")
	check := gitCheck(clock, git.dir)

	for range 3 {
		wantPass(t, check)
	}
	git.prints("git version 2.30.0")
	clock.advance(59 * time.Minute)
	wantPass(t, check)
	if got := git.calls(); got != 1 {
		t.Errorf("git ran %d times within the hour of its pass, want 1", got)
	}

	clock.advance(2 * time.Minute)
	wantBlocked(t, check, "2.30.0")
	git.prints("git version 2.31.0")
	wantPass(t, check)

	git.prints("git version 2.30.0")
	git.replace()
	wantBlocked(t, check, "2.30.0")
}

func TestGitCheckIsNotBlockedByAGitThatBrieflyFails(t *testing.T) {
	clock := newClock()
	git := newFakeGit(t, t.TempDir(), "git version 2.50.1")
	check := gitCheck(clock, git.dir)

	git.write("fail-once", "")
	wantPass(t, check)
	if got := git.calls(); got != 2 {
		t.Errorf("git ran %d times after failing once, want 2", got)
	}

	git.write("fail", "")
	clock.advance(2 * time.Hour)
	wantPass(t, check)
	if got := git.calls(); got != 4 {
		t.Errorf("git ran %d times at a recheck that failed, want 4", got)
	}

	git.replace()
	wantBlocked(t, check, "cannot be read")
}

func TestGitCheckFailsClosedUntilAGitHasPassed(t *testing.T) {
	git := newFakeGit(t, t.TempDir(), "git version 2.50.1")
	git.write("fail", "")
	check := gitCheck(newClock(), git.dir)

	wantBlocked(t, check, "cannot be read")
	if got := git.calls(); got != 2 {
		t.Errorf("git ran %d times before it was taken to be unreadable, want 2", got)
	}

	git.remove("fail")
	wantPass(t, check)
}

func TestGitCheckGivesUpOnAGitThatHangs(t *testing.T) {
	git := newFakeGit(t, t.TempDir(), "git version 2.50.1")
	git.write("hang", "")
	check := gitCheck(newClock(), git.dir)
	check.Timeout = 100 * time.Millisecond

	wantBlocked(t, check, "cannot be read")
}

func TestGitCheckRunsOneCheckAtATime(t *testing.T) {
	git := newFakeGit(t, t.TempDir(), "git version 2.50.1")
	check := gitCheck(newClock(), git.dir)

	var checks sync.WaitGroup
	for range 8 {
		checks.Go(func() { wantPass(t, check) })
	}
	checks.Wait()

	if got := git.calls(); got != 1 {
		t.Errorf("git ran %d times for checks made at once, want 1", got)
	}
}

func TestGitCheckNamesALongPathWithinTheLimit(t *testing.T) {
	dir := t.TempDir()
	for range 4 {
		dir = filepath.Join(dir, strings.Repeat("d", 200))
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Skipf("no path that long here: %v", err)
	}
	git := newFakeGit(t, dir, "git version 2.30.0")

	wantBlocked(t, gitCheck(newClock(), git.dir), "dddd/git is too old")
}

func TestSupervisorTakesNoTaskWhileGitIsTooOld(t *testing.T) {
	git := newFakeGit(t, t.TempDir(), "git version 2.30.0")
	b := newBench(t, "done")
	b.supervisor.GitVersion = gitCheck(newClock(), git.dir)
	b.server.QueueTask("May I?")
	b.start()
	waitFor(t, "several polls", func() bool { return b.link.fetched() >= 5 })

	if claimed := b.link.claimed(); len(claimed) != 0 {
		t.Errorf("claimed %v with an old git, want nothing", claimed)
	}
	if reason := b.supervisor.Reason(t.Context()); !strings.Contains(reason, "2.30.0") || !strings.Contains(reason, git.path()) {
		t.Errorf("Reason() = %q, want it to name the version and %s", reason, git.path())
	}

	git.prints("git version 2.50.1")
	b.waitForResult()

	if reason := b.supervisor.Reason(t.Context()); reason != "" {
		t.Errorf("Reason() once git is upgraded = %q, want empty", reason)
	}
}
