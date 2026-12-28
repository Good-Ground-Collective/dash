package tasks_test

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// twoPatches are mails that git am takes: the first does not apply to what the
// default branch has, and the second does.
const twoPatches = `From 1111111111111111111111111111111111111111 Mon Sep 17 00:00:00 2001
From: Someone <someone@example.invalid>
Date: Mon, 5 Jan 2026 00:00:00 +0000
Subject: [PATCH 1/2] the patch that stops

---
diff --git a/first.txt b/first.txt
--- a/first.txt
+++ b/first.txt
@@ -1 +1 @@
-a line that is not there
+only in the patch
--
2.50

From 2222222222222222222222222222222222222222 Mon Sep 17 00:00:00 2001
From: Someone <someone@example.invalid>
Date: Mon, 5 Jan 2026 00:00:00 +0000
Subject: [PATCH 2/2] the patch that waits

---
diff --git a/waiting.txt b/waiting.txt
new file mode 100644
--- /dev/null
+++ b/waiting.txt
@@ -0,0 +1 @@
+waited its turn
--
2.50

`

// stopPatches leaves a git am in dir stopped at its first patch, with the
// patches nowhere but in its folder, which it answers.
func stopPatches(t *testing.T, dir string) string {
	t.Helper()

	mails := filepath.Join(t.TempDir(), "patches.mbox")
	writeFile(t, mails, twoPatches)
	gitFails(t, dir, "am", mails)
	if err := os.Remove(mails); err != nil {
		t.Fatal(err)
	}
	return git(t, dir, "rev-parse", "--path-format=absolute", "--git-path", "rebase-apply")
}

func TestBoxedStoppedPatchesKeepTheFolder(t *testing.T) {
	nested := func(t *testing.T, f *boxedFixture) string {
		inner := filepath.Join(f.dir, "inner")
		git(t, f.dir, "clone", "--quiet", f.repos.origin, inner)
		git(t, inner, "remote", "set-url", "origin", networkURL)
		return inner
	}
	linked := func(t *testing.T, repository, worktree string) string {
		git(t, repository, "worktree", "add", "--quiet", "--detach", worktree)
		return worktree
	}
	cases := map[string]struct {
		in func(t *testing.T) (f *boxedFixture, worktree string)
		at string
	}{
		"in the clone": {func(t *testing.T) (*boxedFixture, string) {
			f := newBoxedIn(t, newRepos(t))
			return f, f.dir
		}, ".git/rebase-apply"},
		"in a linked worktree inside the folder": {func(t *testing.T) (*boxedFixture, string) {
			f := newBoxedIn(t, newRepos(t))
			return f, linked(t, f.dir, filepath.Join(f.dir, "linked"))
		}, ".git/worktrees/linked/rebase-apply"},
		"in a linked worktree outside the folder": {func(t *testing.T) (*boxedFixture, string) {
			f := newBoxedIn(t, newRepos(t))
			return f, linked(t, f.dir, filepath.Join(t.TempDir(), "outside"))
		}, ".git/worktrees/outside/rebase-apply"},
		"in a repository inside the folder": {func(t *testing.T) (*boxedFixture, string) {
			f := newBoxedIn(t, newRepos(t))
			return f, nested(t, f)
		}, "inner/.git/rebase-apply"},
		"in a linked worktree of a repository inside the folder": {func(t *testing.T) (*boxedFixture, string) {
			f := newBoxedIn(t, newRepos(t))
			return f, linked(t, nested(t, f), filepath.Join(t.TempDir(), "outside"))
		}, "inner/.git/worktrees/outside/rebase-apply"},
		"in a submodule": {func(t *testing.T) (*boxedFixture, string) {
			return withSubmodule(t)
		}, ".git/modules/sub/rebase-apply"},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			f, worktree := c.in(t)
			patches := stopPatches(t, worktree)
			want := contents(t, patches)

			err := f.workspaces.Shelve(t.Context(), "task-1")

			if err == nil || !strings.Contains(err.Error(), "a git am is stopped") || !strings.Contains(err.Error(), " "+c.at) {
				t.Fatalf("Shelve() = %v, want it to name the git am in %s", err, c.at)
			}
			if again := f.prepareBoxed(); again != f.dir {
				t.Errorf("the resumed folder is %s, want %s", again, f.dir)
			}
			got := contents(t, patches)
			for file, content := range want {
				if got[file] != content {
					t.Errorf("%s = %q, want %q", file, got[file], content)
				}
			}
			if shown := git(t, worktree, "am", "--show-current-patch=diff"); !strings.Contains(shown, "+only in the patch") {
				t.Errorf("the current patch = %q", shown)
			}

			git(t, worktree, "am", "--abort")
			f.resumeBoxed()
		})
	}
}

func TestBoxedFinishedPatchesAreSaved(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	stopPatches(t, f.dir)
	if err := f.workspaces.Shelve(t.Context(), "task-1"); err == nil {
		t.Fatal("Shelve() succeeded, want the folder kept for the git am")
	}
	writeFile(t, filepath.Join(f.dir, "first.txt"), "only in the patch")
	git(t, f.dir, "add", "first.txt")
	git(t, f.dir, "am", "--continue")
	made := git(t, f.dir, "rev-parse", "HEAD")

	f.resumeBoxed()

	if got := git(t, f.dir, "rev-parse", "HEAD"); got != made {
		t.Errorf("HEAD = %s, want %s", got, made)
	}
	if got := git(t, f.dir, "log", "--reverse", "--format=%s", "origin/main..HEAD"); got != "the patch that stops\nthe patch that waits" {
		t.Errorf("commits = %q, want both patches", got)
	}
}

// stopApplyRebase leaves in dir a rebase that applies patches, stopped at its
// second commit, with two after it, one more that its base already has, and an
// edit put aside. It answers every commit that only the rebase knows of.
func stopApplyRebase(t *testing.T, dir string) []string {
	t.Helper()

	commit := func(name, content string) {
		writeFile(t, filepath.Join(dir, name), content)
		git(t, dir, "add", name)
		git(t, dir, "commit", "--quiet", "-m", name+" "+content)
	}
	start := git(t, dir, "rev-parse", "HEAD")
	commit("first.txt", "of the base")
	commit("both.txt", "in both")
	base := git(t, dir, "rev-parse", "HEAD")
	git(t, dir, "checkout", "--quiet", "--detach", start)
	commit("applied.txt", "applied")
	commit("first.txt", "stops")
	commit("both.txt", "in both")
	commit("first.txt", "stops again")
	commit("last.txt", "last")
	commits := strings.Fields(git(t, dir, "rev-list", start+"..HEAD"))
	writeFile(t, filepath.Join(dir, "last.txt"), "put aside")

	gitFails(t, dir, "rebase", "--apply", "--autostash", base)

	state := git(t, dir, "rev-parse", "--path-format=absolute", "--git-path", "rebase-apply")
	commits = append(commits, strings.TrimSpace(read(t, filepath.Join(state, "autostash"))), base, git(t, dir, "rev-parse", "HEAD"))
	if slices.Contains(commits[:5], commits[7]) || commits[7] == base {
		t.Fatal("the rebase applied nothing before it stopped")
	}
	return commits
}

func TestBoxedCommitsOfARebaseThatAppliesPatchesAreKept(t *testing.T) {
	stops := map[string]func(t *testing.T, dir string){
		"stopped with commits to apply": func(*testing.T, string) {},
		"stopped again after one was skipped": func(t *testing.T, dir string) {
			gitFails(t, dir, "rebase", "--skip")
		},
	}
	places := map[string]func(t *testing.T, f *boxedFixture) string{
		"in the clone": func(_ *testing.T, f *boxedFixture) string { return f.dir },
		"in a linked worktree outside the folder": func(t *testing.T, f *boxedFixture) string {
			outside := filepath.Join(t.TempDir(), "outside")
			git(t, f.dir, "worktree", "add", "--quiet", "--detach", outside)
			return outside
		},
	}
	for stop, more := range stops {
		for place, where := range places {
			t.Run(stop+"/"+place, func(t *testing.T) {
				f := newBoxedIn(t, newRepos(t))
				dir := where(t, f)
				commits := stopApplyRebase(t, dir)
				more(t, dir)
				if _, err := os.Stat(git(t, dir, "rev-parse", "--path-format=absolute", "--git-path", "rebase-apply/rebasing")); err != nil {
					t.Fatalf("no rebase is stopped: %v", err)
				}
				git(t, f.dir, "reflog", "expire", "--expire=now", "--all")
				for _, name := range []string{"ORIG_HEAD", "REBASE_HEAD"} {
					removeAll(t, git(t, dir, "rev-parse", "--path-format=absolute", "--git-path", name))
				}

				for range 2 {
					f.shelve()
					for _, commit := range commits {
						f.wantReached(commit)
					}
					f.dir = f.prepareBoxed()
				}
			})
		}
	}
}
