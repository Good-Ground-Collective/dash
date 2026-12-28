package tasks_test

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
)

// sameMoment dates each file at one moment an hour ago, as if they were all
// written within the same second.
func sameMoment(t *testing.T, at time.Time, files ...string) {
	t.Helper()

	for _, file := range files {
		if err := os.Chtimes(file, at, at); err != nil {
			t.Fatal(err)
		}
	}
}

// editUnseen leaves in dir an edit of name that keeps its size and times, made
// in the moment the index was written, so that only the content tells it apart.
func editUnseen(t *testing.T, dir, name string) {
	t.Helper()

	at := time.Now().Add(-time.Hour).Truncate(time.Second)
	file := filepath.Join(dir, name)
	git(t, dir, "config", "core.trustctime", "false")
	writeFile(t, file, "value = 2")
	sameMoment(t, at, file)
	git(t, dir, "add", name)
	sameMoment(t, at, git(t, dir, "rev-parse", "--path-format=absolute", "--git-path", "index"))
	writeFile(t, file, "value = 3")
	sameMoment(t, at, file)
}

func TestBoxedSaveSeesAnEditMadeAsTheIndexWasWritten(t *testing.T) {
	cases := map[string]func(t *testing.T, dir string) string{
		"in the clone": func(_ *testing.T, dir string) string { return dir },
		"in a linked worktree": func(t *testing.T, dir string) string {
			linked := filepath.Join(dir, "linked")
			git(t, dir, "worktree", "add", "--quiet", "--detach", linked)
			return linked
		},
	}
	for name, where := range cases {
		t.Run(name, func(t *testing.T) {
			f := newBoxedIn(t, newRepos(t))
			editUnseen(t, where(t, f.dir), "racy.txt")

			f.shelve()

			saved := f.savedTip()
			if name == "in a linked worktree" {
				saved = git(t, f.repos.clone, "log", "--format=%H", "--grep=in the worktree linked", saved)
			} else {
				saved += "^1"
			}
			if got := git(t, f.repos.clone, "show", saved+":racy.txt"); got != "value = 3" {
				t.Errorf("saved file = %q, want value = 3", got)
			}
		})
	}
}

func TestBoxedSaveSeesAnEditInARepositoryInTheFolder(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	inner := filepath.Join(f.dir, "inner")
	git(t, f.dir, "clone", "--quiet", f.repos.origin, inner)
	at := time.Now().Add(-time.Hour).Truncate(time.Second)
	file := filepath.Join(inner, "first.txt")
	content := read(t, file)
	git(t, inner, "config", "core.trustctime", "false")
	writeFile(t, file, content+".")
	writeFile(t, file, content)
	sameMoment(t, at, file)
	git(t, inner, "add", "first.txt")
	sameMoment(t, at, filepath.Join(inner, ".git", "index"))
	writeFile(t, file, strings.Repeat("x", len(content)))
	sameMoment(t, at, file)

	if err := f.workspaces.Release(t.Context(), "task-1"); err == nil {
		t.Fatal("Release() succeeded, want the folder kept for the edit")
	}
}

func TestBoxedAnnotatedTagOfAPushedCommitComesBack(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	if got := git(t, f.dir, "config", "remote.origin.tagOpt"); got != "--no-tags" {
		t.Errorf("tagOpt = %q, want --no-tags", got)
	}
	git(t, f.dir, "tag", "-a", "noted", "-m", "only here", "origin/main")
	tag := git(t, f.dir, "rev-parse", "noted")

	f.resumeBoxed()

	if got := git(t, f.dir, "rev-parse", "noted"); got != tag {
		t.Errorf("tag = %s, want %s", got, tag)
	}
}

func TestBoxedCommitPushedElsewhereThanTheRepositoryIsSaved(t *testing.T) {
	cases := map[string]func(t *testing.T, dir, elsewhere string){
		"to another remote": func(t *testing.T, dir, elsewhere string) {
			git(t, dir, "remote", "add", "mirror", elsewhere)
			git(t, dir, "push", "--quiet", "mirror", "HEAD:refs/heads/work")
		},
		"to origin pointed elsewhere": func(t *testing.T, dir, elsewhere string) {
			git(t, dir, "remote", "set-url", "origin", elsewhere)
			git(t, dir, "push", "--quiet", "origin", "HEAD:refs/heads/work")
		},
		"to origin's push address": func(t *testing.T, dir, elsewhere string) {
			git(t, dir, "remote", "set-url", "--push", "origin", elsewhere)
			git(t, dir, "push", "--quiet", "origin", "HEAD:refs/heads/work")
		},
		"to origin rewritten by a setting": func(t *testing.T, dir, elsewhere string) {
			git(t, dir, "config", "url."+elsewhere+".insteadOf", "https://github.com/owner/repo.git")
			git(t, dir, "push", "--quiet", "origin", "HEAD:refs/heads/work")
		},
		"to origin pointed elsewhere for a while": func(t *testing.T, dir, elsewhere string) {
			address := git(t, dir, "remote", "get-url", "origin")
			git(t, dir, "remote", "set-url", "origin", elsewhere)
			git(t, dir, "push", "--quiet", "origin", "HEAD:refs/heads/work")
			git(t, dir, "remote", "set-url", "origin", address)
		},
		"to a push address origin had for a while": func(t *testing.T, dir, elsewhere string) {
			git(t, dir, "config", "remote.origin.pushurl", elsewhere)
			git(t, dir, "push", "--quiet", "origin", "HEAD:refs/heads/work")
			git(t, dir, "config", "--unset", "remote.origin.pushurl")
		},
		"to a remote that writes origin's refs": func(t *testing.T, dir, elsewhere string) {
			git(t, dir, "remote", "add", "mirror", elsewhere)
			git(t, dir, "config", "remote.mirror.fetch", "+refs/heads/*:refs/remotes/origin/*")
			git(t, dir, "push", "--quiet", "mirror", "HEAD:refs/heads/work")
		},
	}
	for name, push := range cases {
		t.Run(name, func(t *testing.T) {
			f := newBoxedIn(t, newRepos(t))
			elsewhere := filepath.Join(t.TempDir(), "elsewhere.git")
			git(t, f.repos.clone, "init", "--quiet", "--bare", elsewhere)
			git(t, f.dir, "commit", "--quiet", "--allow-empty", "-m", "not on GitHub")
			made := git(t, f.dir, "rev-parse", "HEAD")
			push(t, f.dir, elsewhere)
			git(t, f.dir, "checkout", "--quiet", "--detach", "HEAD~1")
			git(t, f.dir, "reflog", "expire", "--expire=now", "--all")

			f.resumeBoxed()

			git(t, f.repos.clone, "merge-base", "--is-ancestor", made, "refs/heads/"+boxedBranch)
		})
	}
}

func TestBoxedBranchesThatDifferOnlyInCaseComeBack(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	git(t, f.dir, "commit", "--quiet", "--allow-empty", "-m", "one")
	one := git(t, f.dir, "rev-parse", "HEAD")
	git(t, f.dir, "commit", "--quiet", "--allow-empty", "-m", "two")
	two := git(t, f.dir, "rev-parse", "HEAD")
	writeFile(t, filepath.Join(f.dir, ".git", "packed-refs"),
		"# pack-refs with: sorted \n"+one+" refs/heads/Feature/x\n"+two+" refs/heads/feature\n")

	f.resumeBoxed()

	want := one + " refs/heads/Feature/x\n" + two + " refs/heads/feature"
	if got := git(t, f.dir, "for-each-ref", "--format=%(objectname) %(refname)", "refs/heads"); got != want {
		t.Errorf("branches = %q, want %q", got, want)
	}
}

func TestBoxedRefsOnABlobOrATreeComeBack(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	writeFile(t, filepath.Join(f.dir, "kept.txt"), "only a ref holds this")
	blob := git(t, f.dir, "hash-object", "-w", "kept.txt")
	git(t, f.dir, "add", "kept.txt")
	tree := git(t, f.dir, "write-tree")
	git(t, f.dir, "rm", "--quiet", "--cached", "kept.txt")
	if err := os.Remove(filepath.Join(f.dir, "kept.txt")); err != nil {
		t.Fatal(err)
	}
	git(t, f.dir, "tag", "on-a-blob", blob)
	git(t, f.dir, "tag", "on-a-tree", tree)
	git(t, f.dir, "tag", "-a", "noted-blob", "-m", "a note", blob)
	want := git(t, f.dir, "for-each-ref", "--format=%(refname) %(objectname)", "refs/tags")

	f.resumeBoxed()
	f.resumeBoxed()

	if got := git(t, f.dir, "for-each-ref", "--format=%(refname) %(objectname)", "refs/tags"); got != want {
		t.Errorf("tags = %q, want %q", got, want)
	}
	if got := git(t, f.dir, "cat-file", "blob", blob); got != "only a ref holds this" {
		t.Errorf("blob = %q", got)
	}
	git(t, f.dir, "cat-file", "-e", tree)
}

func TestBoxedFolderThatIsNoLongerTheCloneKeepsTheEarlierSave(t *testing.T) {
	cases := map[string]func(t *testing.T, dir string){
		"emptied": func(*testing.T, string) {},
		"made a new repository": func(t *testing.T, dir string) {
			git(t, dir, "init", "--quiet")
		},
	}
	for name, after := range cases {
		t.Run(name, func(t *testing.T) {
			f := newBoxedIn(t, newRepos(t))
			writeFile(t, filepath.Join(f.dir, "note.txt"), "kept")
			f.shelve()
			earlier := f.savedTip()
			f.dir = f.prepareBoxed()
			entries, err := os.ReadDir(f.dir)
			if err != nil {
				t.Fatal(err)
			}
			for _, entry := range entries {
				if err := os.RemoveAll(filepath.Join(f.dir, entry.Name())); err != nil {
					t.Fatal(err)
				}
			}
			after(t, f.dir)

			f.shelve()

			if got := f.savedTip(); got != earlier {
				t.Errorf("saved branch = %q, want %s", got, earlier)
			}
		})
	}
}

func TestBoxedStagedWorkOfAWorktreeOutsideTheFolderIsSaved(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	outside := filepath.Join(t.TempDir(), "outside")
	git(t, f.dir, "worktree", "add", "--quiet", "--detach", outside)
	writeFile(t, filepath.Join(outside, "staged.txt"), "staged outside")
	git(t, outside, "add", "staged.txt")

	f.shelve()

	staged := git(t, f.repos.clone, "log", "--format=%H", "--grep=Staged in a worktree", boxedBranch)
	if got := git(t, f.repos.clone, "show", staged+":staged.txt"); got != "staged outside" {
		t.Errorf("saved staged file = %q", got)
	}
}

func TestBoxedSaveFailsOnARefItCannotRead(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	writeFile(t, filepath.Join(f.dir, ".git", "refs", "heads", "damaged"), "not a commit\n")
	if exec.Command("git", "-C", f.dir, "rev-parse", "--verify", "damaged").Run() == nil {
		t.Fatal("the ref is not damaged")
	}

	if err := f.workspaces.Release(t.Context(), "task-1"); err == nil {
		t.Fatal("Release() succeeded, want it to fail")
	}
}

// closeFiles takes every permission off the files of dir called names.
func closeFiles(t *testing.T, dir string, names ...string) {
	t.Helper()

	for _, name := range names {
		if err := os.Chmod(filepath.Join(dir, name), 0); err != nil {
			t.Fatal(err)
		}
	}
}

func TestBoxedSaveReadsReflogsTheTaskClosed(t *testing.T) {
	t.Run("of the stashes", func(t *testing.T) {
		f := newBoxedIn(t, newRepos(t))
		for _, stashed := range []string{"older", "newer"} {
			writeFile(t, filepath.Join(f.dir, "first.txt"), stashed)
			git(t, f.dir, "stash", "push", "--quiet", "-m", stashed)
		}
		want := git(t, f.dir, "stash", "list", "--format=%H %gs")
		closeFiles(t, f.dir, ".git/logs/refs/stash")

		f.resumeBoxed()

		if diff := cmp.Diff(want, git(t, f.dir, "stash", "list", "--format=%H %gs")); diff != "" {
			t.Errorf("stashes (-want +got):\n%s", diff)
		}
	})
	t.Run("of HEAD and its branch", func(t *testing.T) {
		f := newBoxedIn(t, newRepos(t))
		git(t, f.dir, "checkout", "--quiet", "-b", "feature")
		git(t, f.dir, "commit", "--quiet", "--allow-empty", "-m", "amended away")
		amended := git(t, f.dir, "rev-parse", "HEAD")
		git(t, f.dir, "commit", "--quiet", "--amend", "--allow-empty", "-m", "kept")
		closeFiles(t, f.dir, ".git/logs/HEAD", ".git/logs/refs/heads/feature")

		f.shelve()

		git(t, f.repos.clone, "merge-base", "--is-ancestor", amended, "refs/heads/"+boxedBranch)
	})
}

func TestBoxedSaveFailsOnAReflogItCannotReadAndLeavesTheWorksModes(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	writeFile(t, filepath.Join(f.dir, "first.txt"), "stashed")
	git(t, f.dir, "stash", "push", "--quiet")
	writeFile(t, filepath.Join(f.dir, ".git", "info", "exclude"), "hidden\n")
	log, hidden := filepath.Join(f.dir, ".git", "logs", "refs", "stash"), filepath.Join(f.dir, "hidden")
	if err := os.Rename(log, hidden); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("../../../hidden", log); err != nil {
		t.Fatal(err)
	}
	closeFiles(t, f.dir, "hidden")
	wantClosed := func(path string) {
		t.Helper()
		info, err := os.Lstat(path)
		if err != nil {
			t.Fatal(err)
		}
		if info.Mode().Perm() != 0 {
			t.Errorf("%s has mode %v, want it left with none", path, info.Mode().Perm())
		}
	}

	err := f.workspaces.Release(t.Context(), "task-1")

	if err == nil || !strings.Contains(err.Error(), "the reflog .git/logs/refs/stash cannot be read") {
		t.Fatalf("Release() = %v, want it to name the reflog", err)
	}
	wantClosed(hidden)

	if err := errors.Join(os.Remove(log), os.Chmod(hidden, 0o600), os.Rename(hidden, log)); err != nil {
		t.Fatal(err)
	}
	shut := filepath.Join(f.dir, "shut.txt")
	writeFile(t, shut, "work")
	closeFiles(t, f.dir, "shut.txt")
	if err := f.workspaces.Release(t.Context(), "task-1"); err == nil {
		t.Fatal("Release() succeeded with a file of the work that cannot be read")
	}
	wantClosed(shut)
}

// gitFails runs a git command that is meant to stop part way, as on a conflict.
func gitFails(t *testing.T, dir string, args ...string) {
	t.Helper()

	command := exec.Command("git", append([]string{"-C", dir}, args...)...)
	if command.Run() == nil {
		t.Fatalf("git %v succeeded, want it to stop", args)
	}
}

// diverged leaves in dir two branches, one and two, that change the same file,
// with two checked out.
func diverged(t *testing.T, dir string) {
	t.Helper()

	for _, branch := range []string{"one", "two"} {
		git(t, dir, "checkout", "--quiet", "-b", branch, "origin/main")
		writeFile(t, filepath.Join(dir, "first.txt"), "of "+branch)
		git(t, dir, "commit", "--quiet", "-am", branch)
	}
}

func TestBoxedSavedNoteSaysWhatWillNotComeBack(t *testing.T) {
	const (
		bisect    = "A bisect was under way"
		picking   = "A cherry-pick was under way"
		conflict  = "Files were in conflict"
		intended  = "marked to be added"
		worktrees = "There were linked worktrees"
		merge     = "A merge was under way"
		rebase    = "A rebase was under way"
		revert    = "A revert was under way"
		symbolic  = "Symbolic refs come back as plain ones"
	)
	cases := map[string]struct {
		leave func(t *testing.T, dir string)
		says  []string
	}{
		"a merge": {func(t *testing.T, dir string) {
			diverged(t, dir)
			gitFails(t, dir, "merge", "one")
		}, []string{conflict, merge}},
		"a merge that changes no file": {func(t *testing.T, dir string) {
			git(t, dir, "checkout", "--quiet", "--detach", "origin/main~1")
			git(t, dir, "merge", "--quiet", "--no-ff", "--no-commit", "-s", "ours", "origin/main")
		}, []string{merge}},
		"a rebase": {func(t *testing.T, dir string) {
			diverged(t, dir)
			gitFails(t, dir, "rebase", "one")
		}, []string{conflict, rebase}},
		"a cherry-pick": {func(t *testing.T, dir string) {
			diverged(t, dir)
			gitFails(t, dir, "cherry-pick", "one")
		}, []string{picking, conflict}},
		"a revert": {func(t *testing.T, dir string) {
			diverged(t, dir)
			writeFile(t, filepath.Join(dir, "first.txt"), "of two again")
			git(t, dir, "commit", "--quiet", "-am", "again")
			gitFails(t, dir, "revert", "--no-edit", "HEAD~1")
		}, []string{conflict, revert}},
		"a bisect": {func(t *testing.T, dir string) {
			git(t, dir, "bisect", "start")
		}, []string{bisect}},
		"a file marked to be added": {func(t *testing.T, dir string) {
			writeFile(t, filepath.Join(dir, "later.txt"), "later")
			git(t, dir, "add", "--intent-to-add", "later.txt")
		}, []string{intended}},
		"a symbolic ref": {func(t *testing.T, dir string) {
			git(t, dir, "symbolic-ref", "refs/heads/alias", "refs/remotes/origin/main")
		}, []string{symbolic}},
		"a linked worktree": {func(t *testing.T, dir string) {
			linked := filepath.Join(dir, "linked")
			git(t, dir, "worktree", "add", "--quiet", "--detach", linked)
			writeFile(t, filepath.Join(linked, "beside.txt"), "beside")
		}, []string{worktrees}},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			r := newRepos(t)
			r.push("second.txt", "two")
			f := newBoxedIn(t, r)
			c.leave(t, f.dir)

			f.shelve()

			note := git(t, f.repos.clone, "show", boxedBranch+":SAVED-BY-DASH.txt")
			var said []string
			for _, sentence := range []string{bisect, picking, conflict, intended, "CRLF", worktrees, merge, rebase, revert, symbolic} {
				if strings.Contains(note, sentence) {
					said = append(said, sentence)
				}
			}
			if diff := cmp.Diff(c.says, said); diff != "" {
				t.Errorf("states in the note (-want +got):\n%s\n%s", diff, note)
			}
			f.dir = f.prepareBoxed()
		})
	}
}

func TestBoxedWorkUnderAutocrlfComesBackWithTheSameContent(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	git(t, f.dir, "config", "core.autocrlf", "true")
	const binary = "\x00\x01\r\n\n\r\x02"
	writeFile(t, filepath.Join(f.dir, "first.txt"), "one\r\ntwo\r\n")
	writeFile(t, filepath.Join(f.dir, "mixed.txt"), "one\r\ntwo\nthree\r\n")
	writeFile(t, filepath.Join(f.dir, "binary.bin"), binary)

	f.resumeBoxed()

	want := map[string]string{"first.txt": "one\ntwo\n", "mixed.txt": "one\ntwo\nthree\n", "binary.bin": binary}
	for name, content := range want {
		if got := read(t, filepath.Join(f.dir, name)); got != content {
			t.Errorf("%s = %q, want %q", name, got, content)
		}
	}
	if note := git(t, f.repos.clone, "show", boxedBranch+":SAVED-BY-DASH.txt"); !strings.Contains(note, "CRLF") {
		t.Errorf("note = %q, want it to say line endings are not kept", note)
	}
}
