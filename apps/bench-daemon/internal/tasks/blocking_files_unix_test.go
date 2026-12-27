//go:build unix

package tasks_test

import (
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"
)

// quickly fails the test when what takes long. Whatever it waits on is a named
// pipe at one of pipes, which are then opened so that it can end.
func quickly(t *testing.T, pipes []string, what func()) {
	t.Helper()

	done := make(chan struct{})
	go func() {
		defer close(done)
		what()
	}()
	select {
	case <-done:
	case <-time.After(20 * time.Second):
		t.Error("still waiting after 20 seconds")
		for released := false; !released; {
			for _, pipe := range pipes {
				if file, err := os.OpenFile(pipe, os.O_RDWR|syscall.O_NONBLOCK, 0); err == nil {
					_ = file.Close()
				}
			}
			select {
			case <-done:
				released = true
			case <-time.After(10 * time.Millisecond):
			}
		}
	}
}

func makePipe(t *testing.T, path string) {
	t.Helper()

	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(path); err != nil {
		t.Fatal(err)
	}
	if err := syscall.Mkfifo(path, 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestGitWorkspacesKeepsAFolderWithAPipeGitWouldWaitOn(t *testing.T) {
	const wait = "git could wait for ever on"
	inner := func(f *chatFixture) string {
		git(f.t, f.dir, "clone", newInnerRepository(f.t), "inner")
		return filepath.Join(f.dir, "inner")
	}
	cases := []struct {
		name string
		why  string
		pipe func(f *chatFixture) string
	}{
		{name: "a .gitignore", why: wait, pipe: func(f *chatFixture) string { return filepath.Join(f.dir, ".gitignore") }},
		{name: "a .gitattributes", why: wait, pipe: func(f *chatFixture) string { return filepath.Join(f.dir, "deep", "er", ".gitattributes") }},
		{name: "a .gitignore in a folder named almost like a git folder", why: wait, pipe: func(f *chatFixture) string { return filepath.Join(f.dir, "sub", ".GIT", ".gitignore") }},
		{name: "info/exclude", why: wait, pipe: func(f *chatFixture) string { return filepath.Join(f.repos.clone, ".git", "info", "exclude") }},
		{name: "info/attributes", why: wait, pipe: func(f *chatFixture) string { return filepath.Join(f.repos.clone, ".git", "info", "attributes") }},
		{name: "a .gitignore of a repository inside", why: wait, pipe: func(f *chatFixture) string { return filepath.Join(inner(f), ".gitignore") }},
		{name: "info/exclude of a repository inside", why: wait, pipe: func(f *chatFixture) string { return filepath.Join(inner(f), ".git", "info", "exclude") }},
		{name: "info/attributes of a repository inside", why: wait, pipe: func(f *chatFixture) string { return filepath.Join(inner(f), ".git", "info", "attributes") }},
		{name: "the index", why: "is no regular file", pipe: func(f *chatFixture) string { return filepath.Join(gitDirOf(f.t, f.dir), "index") }},
		{name: "MERGE_HEAD", why: "is no regular file", pipe: func(f *chatFixture) string { return filepath.Join(gitDirOf(f.t, f.dir), "MERGE_HEAD") }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newChatFixture(t)
			f.write("unpushed.txt", unpushed)
			pipe := tc.pipe(f)
			makePipe(t, pipe)

			quickly(t, []string{pipe}, func() { f.wantKept(tc.why) })
		})
	}
}

func TestGitWorkspacesJudgesARulesFileThatIsALinkByWhatItLeadsTo(t *testing.T) {
	f := newChatFixture(t)
	f.write("unpushed.txt", unpushed)
	f.write("rules", "*.log\n")
	makePipe(t, filepath.Join(f.dir, "pipe"))
	rules := filepath.Join(f.dir, "sub", ".gitignore")
	link := func(target string) {
		t.Helper()
		_ = os.Remove(rules)
		if err := os.MkdirAll(filepath.Dir(rules), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(target, rules); err != nil {
			t.Fatal(err)
		}
	}

	link(filepath.Join(f.dir, "pipe"))
	quickly(t, []string{filepath.Join(f.dir, "pipe")}, func() { f.wantKept("git could wait for ever on") })
	link("/dev/zero")
	f.wantKept("git could wait for ever on")

	for _, target := range []string{os.DevNull, "missing", "../rules"} {
		link(target)
		if err := f.workspaces.Shelve(t.Context(), "task-1"); err != nil {
			t.Errorf("Shelve() with a link to %s failed: %v", target, err)
		}
		f.prepare("task-1")
	}
}

func TestGitWorkspacesKeepsAFolderTooDeepToLookThrough(t *testing.T) {
	f := newChatFixture(t)
	f.write("unpushed.txt", unpushed)
	root, err := os.OpenRoot(f.dir)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = root.Close() }()
	if err := root.MkdirAll(strings.Repeat("deep/", 1000), 0o700); err != nil {
		t.Fatal(err)
	}

	f.wantKept(syscall.ENAMETOOLONG.Error())
}

func TestGitWorkspacesMakesNoFolderInACloneGitWouldWaitIn(t *testing.T) {
	f := newChatFixture(t)
	pipe := filepath.Join(f.repos.clone, ".git", "info", "attributes")
	makePipe(t, pipe)

	quickly(t, []string{pipe}, func() {
		_, err := f.workspaces.Prepare(t.Context(), chatAssignment("task-2"))
		if err == nil || !strings.Contains(err.Error(), "git could wait for ever on") {
			t.Errorf("Prepare() = %v, want an error naming the pipe", err)
		}
	})
}

// neverEnding answers a git that, asked for command, starts a child that
// ignores a request to end and waits for it. The child's pid goes in the file.
func neverEnding(t *testing.T, command string) (program, pidFile string) {
	t.Helper()

	dir := t.TempDir()
	program, pidFile = filepath.Join(dir, "git"), filepath.Join(dir, "child.pid")
	script := `#!/bin/sh
case " $* " in
*" ` + command + ` "*) trap '' TERM; sleep 600 & echo $! > '` + pidFile + `'; wait ;;
*) exec git "$@" ;;
esac
`
	if err := os.WriteFile(program, []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	return program, pidFile
}

func wantEnded(t *testing.T, pidFile string) {
	t.Helper()

	content, err := os.ReadFile(pidFile)
	if err != nil {
		t.Fatalf("git was never asked: %v", err)
	}
	pid, err := strconv.Atoi(strings.TrimSpace(string(content)))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = syscall.Kill(pid, syscall.SIGKILL) })
	waitFor(t, "git's child to be gone", func() bool { return errors.Is(syscall.Kill(pid, 0), syscall.ESRCH) })
}

func TestGitWorkspacesEndsASaveAtItsTimeLimitAndSavesLater(t *testing.T) {
	f := newChatFixture(t)
	f.write("unpushed.txt", unpushed)
	program, pidFile := neverEnding(t, "add -A")
	f.workspaces.Program, f.workspaces.SaveLimit = program, 3*time.Second

	f.wantKept("stopped at its time limit of 3s")

	wantEnded(t, pidFile)
	f.workspaces.Program, f.workspaces.SaveLimit = "", 0
	f.release()
	if got := f.saved()["unpushed.txt"]; got != unpushed {
		t.Errorf("saved unpushed.txt = %q, want %q", got, unpushed)
	}
}

func TestGitWorkspacesEndsAResumeAtItsTimeLimitAndResumesLater(t *testing.T) {
	for _, command := range []string{"worktree add", "restore"} {
		t.Run(command, func(t *testing.T) {
			f := newChatFixture(t)
			f.write("unpushed.txt", unpushed)
			f.shelve()
			program, pidFile := neverEnding(t, command)
			f.workspaces.Program, f.workspaces.ResumeLimit = program, 3*time.Second

			_, err := f.workspaces.Prepare(t.Context(), chatAssignment("task-1"))

			if err == nil || !strings.Contains(err.Error(), "still on the branch "+savedRef) || !strings.Contains(err.Error(), "time limit of 3s") {
				t.Errorf("Prepare() = %v, want an error naming the branch and the limit", err)
			}
			wantEnded(t, pidFile)
			f.wantGone()

			f.workspaces.Program, f.workspaces.ResumeLimit = "", 0
			f.prepare("task-1")
			if got, err := os.ReadFile(filepath.Join(f.dir, "unpushed.txt")); err != nil || string(got) != unpushed {
				t.Errorf("unpushed.txt after the resume = %q, %v, want %q", got, err, unpushed)
			}
		})
	}
}

func TestSupervisorKeepsPollingAndStopsWhenAClosedChatLeftAPipe(t *testing.T) {
	for _, name := range []string{".gitignore", ".gitattributes"} {
		t.Run(name, func(t *testing.T) {
			b := newKeptBench(t)
			mission, first, stop := b.rest()
			pipe := filepath.Join(first.Dir, name)
			makePipe(t, pipe)

			quickly(t, []string{pipe}, func() {
				b.server.EndChat(mission)
				b.said("git could wait for ever on")
				b.polledAgain()
				stop()
			})

			b.wantWork(first.Dir)
			if _, ok := b.entry(mission); !ok {
				t.Error("the chat's entry is gone, want it kept with its folder")
			}
		})
	}
}
