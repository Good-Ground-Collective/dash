package tasks_test

import (
	"errors"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

const (
	networkURL = "https://github.com/owner/other.git"

	nestedNote  = "A repository inside the folder was not kept"
	startedNote = "A repository was started in a folder whose files were saved"
	outsideNote = "A linked worktree was outside the task's folder"
)

func (f *boxedFixture) note() string {
	f.t.Helper()

	if f.savedTip() == "" {
		return ""
	}
	return git(f.t, f.repos.clone, "show", boxedBranch+":SAVED-BY-DASH.txt")
}

// wantReached fails unless the saved branch reaches the object.
func (f *boxedFixture) wantReached(object string) {
	f.t.Helper()

	if !strings.Contains(git(f.t, f.repos.clone, "rev-list", "--objects", "--no-object-names", boxedBranch), object) {
		f.t.Errorf("the saved branch does not reach %s", object)
	}
}

// bare makes a repository outside the task's folder that no network reaches.
func bare(t *testing.T) string {
	t.Helper()

	dir := filepath.Join(t.TempDir(), "elsewhere.git")
	git(t, t.TempDir(), "init", "--quiet", "--bare", dir)
	return dir
}

func TestBoxedPushedBranchIsSavedAndResumedOn(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	git(t, f.dir, "checkout", "--quiet", "-b", "feature")
	writeFile(t, filepath.Join(f.dir, "made.txt"), "made")
	git(t, f.dir, "add", "made.txt")
	git(t, f.dir, "commit", "--quiet", "-m", "made")
	address := git(t, f.dir, "remote", "get-url", "origin")
	git(t, f.dir, "remote", "set-url", "origin", bare(t))
	git(t, f.dir, "push", "--quiet", "origin", "feature")
	git(t, f.dir, "remote", "set-url", "origin", address)

	f.resumeBoxed()

	if got := git(t, f.dir, "symbolic-ref", "HEAD"); got != "refs/heads/feature" {
		t.Errorf("HEAD = %s, want the pushed branch", got)
	}
	if got := read(t, filepath.Join(f.dir, "made.txt")); got != "made" {
		t.Errorf("made.txt = %q", got)
	}
}

func TestBoxedCommitOnlyFetchHeadNamesIsSaved(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	other := filepath.Join(t.TempDir(), "other")
	git(t, f.dir, "clone", "--quiet", f.dir, other)
	git(t, other, "commit", "--quiet", "--allow-empty", "-m", "fetched")
	made := git(t, other, "rev-parse", "HEAD")
	git(t, f.dir, "fetch", "--quiet", other, "HEAD")

	f.shelve()

	f.wantReached(made)
}

func TestBoxedRemoteTrackingRefOnATagIsSaved(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	git(t, f.dir, "tag", "-a", "noted", "-m", "only here", "origin/main")
	tag := git(t, f.dir, "rev-parse", "noted")
	git(t, f.dir, "update-ref", "refs/remotes/origin/noted", tag)
	git(t, f.dir, "tag", "-d", "noted")

	f.resumeBoxed()
	f.resumeBoxed()

	if got := git(t, f.dir, "cat-file", "-t", tag); got != "tag" {
		t.Errorf("object = %s, want the tag", got)
	}
}

func TestBoxedRepositoryInTheFolderCountsOnlyNetworkRemotesAsPushed(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	inner := filepath.Join(f.dir, "inner")
	git(t, f.dir, "clone", "--quiet", f.repos.origin, inner)
	git(t, inner, "checkout", "--quiet", "-b", "work")
	git(t, inner, "commit", "--quiet", "--allow-empty", "-m", "made inside")
	git(t, inner, "push", "--quiet", "origin", "work")

	refuse := func(name string, set func(t *testing.T), unset ...string) {
		t.Helper()
		t.Run(name, func(t *testing.T) {
			set(t)
			err := f.workspaces.Release(t.Context(), "task-1")
			if err == nil || !strings.Contains(err.Error(), "the repository inner has commits") {
				t.Fatalf("Release() = %v, want it to name the repository", err)
			}
			if _, err := os.Stat(inner); err != nil {
				t.Fatalf("the repository is gone: %v", err)
			}
			if len(unset) > 0 {
				git(t, inner, unset...)
			}
		})
	}
	for _, address := range []string{
		f.repos.origin, "file://" + f.repos.origin, "../other.git", "ext::sh -c true", "https::" + networkURL,
		"http://localhost/x.git", "https://user@LOCALHOST:8080/x.git", "http://git.localhost/x", "ssh://git@127.0.0.1:22/x",
		"http://2130706433/x", "http://127.1/x", "git://0.0.0.0/x", "http://[::1]/x", "ssh://[::ffff:127.0.0.1]/x",
		"git@localhost:x.git", "localhost:x.git", "git@127.0.0.2:x", "[::1]:x", "git@[localhost:22]:x",
	} {
		refuse(address, func(t *testing.T) { git(t, inner, "remote", "set-url", "origin", address) })
	}
	git(t, inner, "remote", "set-url", "origin", networkURL)
	refuse("a push address on this machine", func(t *testing.T) {
		git(t, inner, "config", "remote.origin.pushurl", f.repos.origin)
	}, "config", "--unset", "remote.origin.pushurl")
	refuse("an address a setting rewrites", func(t *testing.T) {
		git(t, inner, "config", "url."+f.repos.origin+".insteadOf", networkURL)
	}, "config", "--unset", "url."+f.repos.origin+".insteadOf")
	refuse("a remote reached by a helper", func(t *testing.T) {
		git(t, inner, "config", "remote.origin.vcs", "helper")
	}, "config", "--unset", "remote.origin.vcs")
	refuse("another remote that writes the same refs", func(t *testing.T) {
		git(t, inner, "config", "remote.mirror.url", f.repos.origin)
		git(t, inner, "config", "remote.mirror.fetch", "+refs/heads/*:refs/remotes/origin/*")
	}, "config", "--remove-section", "remote.mirror")
	refuse("refs of a remote that is gone", func(t *testing.T) {
		git(t, inner, "config", "--rename-section", "remote.origin", "remote.renamed")
		git(t, inner, "config", "remote.renamed.fetch", "+refs/heads/*:refs/remotes/renamed/*")
	}, "config", "--rename-section", "remote.renamed", "remote.origin")
	git(t, inner, "config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*")

	if err := f.workspaces.Release(t.Context(), "task-1"); err != nil {
		t.Fatalf("Release() with a network remote failed: %v", err)
	}
	if note := f.note(); !strings.Contains(note, nestedNote) {
		t.Errorf("note = %q, want it to tell of the repository", note)
	}
}

func TestBoxedRepositoryInTheFolderIsAlwaysToldOf(t *testing.T) {
	cases := map[string]struct {
		leave func(t *testing.T, f *boxedFixture)
		says  string
	}{
		"pushed elsewhere before its address was changed": {func(t *testing.T, f *boxedFixture) {
			inner := filepath.Join(f.dir, "sub")
			git(t, f.dir, "clone", "--quiet", bare(t), inner)
			git(t, inner, "commit", "--quiet", "--allow-empty", "-m", "made inside")
			git(t, inner, "push", "--quiet", "origin", "HEAD")
			git(t, inner, "remote", "set-url", "origin", networkURL)
		}, nestedNote},
		"with no commit": {func(t *testing.T, f *boxedFixture) {
			git(t, f.dir, "init", "--quiet", filepath.Join(f.dir, "sub"))
		}, nestedNote},
		"the ssh form of an address": {func(t *testing.T, f *boxedFixture) {
			inner := filepath.Join(f.dir, "sub")
			git(t, f.dir, "clone", "--quiet", f.repos.origin, inner)
			git(t, inner, "remote", "set-url", "origin", "git@github.com:owner/other.git")
		}, nestedNote},
		"started where files are tracked": {func(t *testing.T, f *boxedFixture) {
			writeFile(t, filepath.Join(f.dir, "package", "file.txt"), "tracked")
			git(t, f.dir, "add", "package")
			git(t, f.dir, "init", "--quiet", filepath.Join(f.dir, "package"))
		}, startedNote},
		"with a linked worktree outside the folder": {func(t *testing.T, f *boxedFixture) {
			inner := filepath.Join(f.dir, "sub")
			git(t, f.dir, "clone", "--quiet", f.repos.origin, inner)
			git(t, inner, "remote", "set-url", "origin", networkURL)
			git(t, inner, "worktree", "add", "--quiet", "--detach", filepath.Join(t.TempDir(), "outside"))
		}, outsideNote},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			f := newBoxedIn(t, newRepos(t))
			c.leave(t, f)

			f.shelve()

			if note := f.note(); !strings.Contains(note, c.says) {
				t.Errorf("note = %q, want it to say %q", note, c.says)
			}
		})
	}
}

func TestBoxedRepositoryKeepsTheFolderForWorkStagedInItsWorktreeOutside(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	inner := filepath.Join(f.dir, "sub")
	outside := filepath.Join(t.TempDir(), "outside")
	git(t, f.dir, "clone", "--quiet", f.repos.origin, inner)
	git(t, inner, "remote", "set-url", "origin", networkURL)
	git(t, inner, "worktree", "add", "--quiet", "--detach", outside)
	writeFile(t, filepath.Join(outside, "staged.txt"), "staged")
	git(t, outside, "add", "staged.txt")

	if err := f.workspaces.Release(t.Context(), "task-1"); err == nil {
		t.Fatal("Release() succeeded, want the folder kept for the staged file")
	}
}

// withSubmodule makes the default branch record a submodule and answers a
// fixture whose clone has it checked out, its repository kept with the clone's.
func withSubmodule(t *testing.T) (f *boxedFixture, sub string) {
	t.Helper()

	r := newRepos(t)
	at := git(t, r.pusher, "rev-parse", "HEAD")
	writeFile(t, filepath.Join(r.pusher, ".gitmodules"), "[submodule \"sub\"]\n\tpath = sub\n\turl = "+networkURL+"\n")
	git(t, r.pusher, "add", ".gitmodules")
	git(t, r.pusher, "update-index", "--add", "--cacheinfo", "160000,"+at+",sub")
	git(t, r.pusher, "commit", "--quiet", "-m", "add a submodule")
	git(t, r.pusher, "push", "--quiet", "origin", "HEAD:main")

	f = newBoxedIn(t, r)
	sub = filepath.Join(f.dir, "sub")
	git(t, f.dir, "clone", "--quiet", r.origin, sub)
	git(t, sub, "checkout", "--quiet", "--detach", at)
	git(t, sub, "remote", "set-url", "origin", networkURL)
	git(t, f.dir, "submodule", "init", "--quiet")
	git(t, f.dir, "submodule", "absorbgitdirs")
	if _, err := os.Stat(filepath.Join(f.dir, ".git", "modules", "sub", "HEAD")); err != nil {
		t.Fatal(err)
	}
	return f, sub
}

func TestBoxedSubmoduleIsToldOfUnlessItIsAsRecorded(t *testing.T) {
	cases := map[string]struct {
		change func(t *testing.T, dir, sub string)
		isTold bool
	}{
		"as recorded": {func(*testing.T, string, string) {}, false},
		"at another commit": {func(t *testing.T, _, sub string) {
			git(t, sub, "checkout", "--quiet", "--detach", "origin/main")
		}, true},
		"pushed from": {func(t *testing.T, _, sub string) {
			git(t, sub, "remote", "set-url", "origin", bare(t))
			git(t, sub, "push", "--quiet", "origin", "HEAD:refs/heads/work")
			git(t, sub, "remote", "set-url", "origin", networkURL)
		}, true},
		"removed after it was at another commit": {func(t *testing.T, _, sub string) {
			git(t, sub, "checkout", "--quiet", "--detach", "origin/main")
			if err := os.RemoveAll(sub); err != nil {
				t.Fatal(err)
			}
			if err := os.Mkdir(sub, 0o700); err != nil {
				t.Fatal(err)
			}
		}, true},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			f, sub := withSubmodule(t)
			c.change(t, f.dir, sub)

			f.shelve()

			note := f.note()
			if isTold := strings.Contains(note, nestedNote); isTold != c.isTold {
				t.Errorf("note = %q, want it to tell of the submodule: %v", note, c.isTold)
			}
			if !c.isTold && note != "" {
				t.Errorf("a save was made for a submodule as recorded: %q", note)
			}
		})
	}
}

// stageConflict puts three versions of a file, each found nowhere else, in the
// index of dir and answers their ids.
func stageConflict(t *testing.T, dir string) []string {
	t.Helper()

	var ids []string
	var entries strings.Builder
	for _, stage := range []string{"1", "2", "3"} {
		file := filepath.Join(t.TempDir(), "version")
		writeFile(t, file, "staged as stage "+stage)
		id := git(t, dir, "hash-object", "-w", file)
		ids = append(ids, id)
		entries.WriteString("100644 " + id + " " + stage + "\tfought.txt\n")
	}
	command := exec.Command("git", "-C", dir, "update-index", "--index-info")
	command.Stdin = strings.NewReader(entries.String())
	if printed, err := command.CombinedOutput(); err != nil {
		t.Fatalf("stage the conflict: %v: %s", err, printed)
	}
	return ids
}

func TestBoxedStagedVersionsInAConflictAreSaved(t *testing.T) {
	cases := map[string]func(t *testing.T, f *boxedFixture) (worktree string, after func()){
		"in the clone": func(_ *testing.T, f *boxedFixture) (string, func()) {
			return f.dir, func() {}
		},
		"in a linked worktree inside the folder": func(_ *testing.T, f *boxedFixture) (string, func()) {
			return filepath.Join(f.dir, "linked"), func() {}
		},
		"in a linked worktree outside the folder": func(t *testing.T, _ *boxedFixture) (string, func()) {
			return filepath.Join(t.TempDir(), "outside"), func() {}
		},
		"in a linked worktree whose folder was deleted": func(t *testing.T, f *boxedFixture) (string, func()) {
			linked := filepath.Join(f.dir, "linked")
			return linked, func() {
				if err := os.RemoveAll(linked); err != nil {
					t.Fatal(err)
				}
			}
		},
	}
	for name, where := range cases {
		t.Run(name, func(t *testing.T) {
			f := newBoxedIn(t, newRepos(t))
			worktree, after := where(t, f)
			if worktree != f.dir {
				git(t, f.dir, "worktree", "add", "--quiet", "--detach", worktree)
			}
			ids := stageConflict(t, worktree)
			writeFile(t, filepath.Join(worktree, "beside.txt"), "staged beside")
			git(t, worktree, "add", "beside.txt")
			ids = append(ids, git(t, worktree, "rev-parse", ":beside.txt"))
			after()

			f.shelve()

			for _, id := range ids {
				f.wantReached(id)
			}
			if note := f.note(); !strings.Contains(note, "Files were in conflict") {
				t.Errorf("note = %q, want it to tell of the conflict", note)
			}
			f.dir = f.prepareBoxed()
		})
	}
}

func TestBoxedLinkedWorktreeOutsideTheFolderIsAlwaysToldOf(t *testing.T) {
	cases := map[string]struct {
		leave func(t *testing.T, dir string)
		says  bool
	}{
		"outside, with a file that is in no index": {func(t *testing.T, dir string) {
			outside := filepath.Join(t.TempDir(), "outside")
			git(t, dir, "worktree", "add", "--quiet", "--detach", outside)
			writeFile(t, filepath.Join(outside, "lost.txt"), "lost")
		}, true},
		"behind a link in the folder": {func(t *testing.T, dir string) {
			linked := filepath.Join(dir, "linked")
			git(t, dir, "worktree", "add", "--quiet", "--detach", linked)
			outside := filepath.Join(t.TempDir(), "outside")
			if err := os.Rename(linked, outside); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(outside, linked); err != nil {
				t.Fatal(err)
			}
			git(t, dir, "config", "core.excludesFile", filepath.Join(dir, ".git", "ignore"))
			writeFile(t, filepath.Join(dir, ".git", "ignore"), "linked\n")
		}, true},
		"deleted from the folder": {func(t *testing.T, dir string) {
			linked := filepath.Join(dir, "linked")
			git(t, dir, "worktree", "add", "--quiet", "--detach", linked)
			if err := os.RemoveAll(linked); err != nil {
				t.Fatal(err)
			}
		}, false},
		"inside, with nothing unsaved": {func(t *testing.T, dir string) {
			git(t, dir, "worktree", "add", "--quiet", "--detach", filepath.Join(dir, "linked"))
		}, false},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			f := newBoxedIn(t, newRepos(t))
			c.leave(t, f.dir)

			f.shelve()

			if note := f.note(); strings.Contains(note, outsideNote) != c.says || (note != "" && !c.says) {
				t.Errorf("note = %q, want it to tell of the worktree: %v", note, c.says)
			}
		})
	}
}

func TestBoxedBranchNamedInOtherBytesThanTextComesBack(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	const branch = "refs/heads/caf\xe9"
	git(t, f.dir, "commit", "--quiet", "--allow-empty", "-m", "on the branch")
	made := git(t, f.dir, "rev-parse", "HEAD")
	writeFile(t, filepath.Join(f.dir, ".git", "packed-refs"), "# pack-refs with: sorted \n"+made+" "+branch+"\n")
	writeFile(t, filepath.Join(f.dir, ".git", "HEAD"), "ref: "+branch+"\n")

	f.resumeBoxed()

	if got := git(t, f.dir, "symbolic-ref", "HEAD"); got != branch {
		t.Errorf("HEAD = %q, want %q", got, branch)
	}
	if got := git(t, f.dir, "rev-parse", "HEAD"); got != made {
		t.Errorf("HEAD is at %s, want %s", got, made)
	}
}

func TestBoxedCloneOfAShallowCloneIsSavedOnceItFetchedTheRest(t *testing.T) {
	r := newRepos(t)
	git(t, r.pusher, "checkout", "--quiet", "-b", "old")
	git(t, r.pusher, "commit", "--quiet", "--allow-empty", "-m", "on an old branch")
	made := git(t, r.pusher, "rev-parse", "HEAD")
	git(t, r.pusher, "push", "--quiet", "origin", "old")
	git(t, r.pusher, "checkout", "--quiet", "-")
	r.push("second.txt", "two")
	r.push("third.txt", "three")
	if err := os.RemoveAll(r.clone); err != nil {
		t.Fatal(err)
	}
	git(t, filepath.Dir(r.clone), "clone", "--quiet", "--depth=1", "file://"+r.origin, r.clone)
	f := newBoxedIn(t, r)
	git(t, f.dir, "fetch", "--quiet", "--unshallow", "file://"+r.origin, "+refs/heads/*:refs/remotes/origin/*")

	f.resumeBoxed()

	git(t, f.repos.clone, "merge-base", "--is-ancestor", made, "refs/heads/"+boxedBranch)
	git(t, f.dir, "cat-file", "-e", made)
	if _, err := os.Stat(filepath.Join(f.dir, ".git", "shallow")); errors.Is(err, fs.ErrNotExist) {
		t.Error("the resumed clone is not cut where the bench's clone is")
	}
}

func TestBoxedLargeFileObjectsAreToldOf(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	writeFile(t, filepath.Join(f.dir, ".git", "lfs", "objects", "aa", "bb", "aabb"), "a large file")

	f.shelve()

	if note := f.note(); !strings.Contains(note, "Git LFS objects") {
		t.Errorf("note = %q, want it to tell of the objects", note)
	}
}

func TestBoxedFilesThatDifferOnlyInCaseAreSavedWhateverTheSettingSays(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	if _, err := os.Stat(filepath.Join(f.dir, "FIRST.txt")); err == nil {
		t.Skip("this file system does not tell names of another case apart")
	}
	git(t, f.dir, "config", "core.ignoreCase", "true")
	writeFile(t, filepath.Join(f.dir, "FIRST.txt"), "in capitals")

	f.resumeBoxed()

	if got := read(t, filepath.Join(f.dir, "FIRST.txt")); got != "in capitals" {
		t.Errorf("FIRST.txt = %q", got)
	}
}

func TestBoxedRefsOfALinkedWorktreeAreSaved(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	linked := filepath.Join(f.dir, "linked")
	git(t, f.dir, "worktree", "add", "--quiet", "--detach", linked)
	file := filepath.Join(t.TempDir(), "held.txt")
	writeFile(t, file, "only a ref of the worktree holds this")
	blob := git(t, linked, "hash-object", "-w", file)
	git(t, linked, "update-ref", "refs/worktree/on-a-blob", blob)
	git(t, linked, "tag", "-a", "noted", "-m", "only in the worktree", blob)
	git(t, linked, "update-ref", "refs/worktree/on-a-tag", "refs/tags/noted")
	git(t, linked, "tag", "-d", "noted")

	f.shelve()

	f.wantReached(blob)
	held := git(t, f.repos.clone, "rev-list", "--objects", "--no-object-names", boxedBranch)
	for _, object := range strings.Fields(held) {
		if git(t, f.repos.clone, "cat-file", "-t", object) == "blob" && strings.Contains(git(t, f.repos.clone, "cat-file", "blob", object), "only in the worktree") {
			return
		}
	}
	t.Error("the saved branch does not hold the tag's message")
}

func TestBoxedHistoryFetchedInPartKeepsTheFolder(t *testing.T) {
	r := newRepos(t)
	git(t, r.pusher, "checkout", "--quiet", "-b", "long")
	for _, message := range []string{"one", "two", "three"} {
		git(t, r.pusher, "commit", "--quiet", "--allow-empty", "-m", message)
	}
	git(t, r.pusher, "push", "--quiet", "origin", "long")
	f := newBoxedIn(t, r)
	git(t, f.dir, "fetch", "--quiet", "--depth=1", "file://"+r.origin, "long:refs/remotes/origin/long")

	if err := f.workspaces.Release(t.Context(), "task-1"); err == nil {
		t.Fatal("Release() succeeded, want the folder kept")
	}
	if _, err := os.Stat(f.dir); err != nil {
		t.Errorf("the folder is gone: %v", err)
	}
}
