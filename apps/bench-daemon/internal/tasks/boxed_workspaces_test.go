package tasks_test

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

const boxedBranch = "dash-task/task-1"

// localContainers runs the script of each run with the node of this machine,
// over folders the test made itself. A save answers answer when it is set.
type localContainers struct {
	down    error
	answer  []byte
	ran     []string
	removed []string
}

func (c *localContainers) RunInFolder(ctx context.Context, run sandbox.FolderRun) error {
	if c.down != nil {
		return c.down
	}
	c.ran = append(c.ran, run.Name)
	if run.Name == "save" && c.answer != nil {
		_, err := run.Output.Write(c.answer)
		return err
	}
	command := exec.CommandContext(ctx, "node", append([]string{"-e", run.Script, "--", run.Dir}, run.Args...)...)
	var said bytes.Buffer
	command.Stdout, command.Stderr = run.Output, &said
	if err := command.Run(); err != nil {
		return fmt.Errorf("%w: %s", err, said.String())
	}
	return nil
}

func (c *localContainers) Remove(_ context.Context, taskID string) error {
	c.removed = append(c.removed, taskID)
	return c.down
}

type boxedFixture struct {
	*chatFixture
	containers *localContainers
}

func newBoxedIn(t *testing.T, r *repos) *boxedFixture {
	t.Helper()

	r.record("session-1", "owner/repo", r.clone)
	containers := &localContainers{}
	f := &boxedFixture{chatFixture: &chatFixture{t: t, repos: r, workspaces: r.workspaces(gitHubURL)}, containers: containers}
	f.workspaces.Boxes = containers
	f.dir = f.prepareBoxed()
	return f
}

func (f *boxedFixture) prepareBoxed() string {
	f.t.Helper()

	dir, err := f.workspaces.PrepareBoxed(f.t.Context(), chatAssignment("task-1"))
	if err != nil {
		f.t.Fatalf("PrepareBoxed() failed: %v", err)
	}
	return dir
}

// resumeBoxed saves the chat's work, removes its folder and makes it again.
func (f *boxedFixture) resumeBoxed() {
	f.t.Helper()

	f.shelve()
	if _, err := os.Lstat(f.dir); !errors.Is(err, os.ErrNotExist) {
		f.t.Fatalf("Lstat(%s) = %v, want the folder gone", f.dir, err)
	}
	f.dir = f.prepareBoxed()
}

func (f *boxedFixture) savedTip() string {
	f.t.Helper()
	return git(f.t, f.repos.clone, "for-each-ref", "--format=%(objectname)", "refs/heads/"+boxedBranch)
}

// described is everything a resume should give back of the folder.
func described(t *testing.T, dir string) map[string]string {
	t.Helper()

	said := map[string]string{
		"status": git(t, dir, "status", "--porcelain", "--untracked-files=all"),
		"staged": git(t, dir, "diff", "--cached"),
		"head":   git(t, dir, "rev-parse", "HEAD"),
		"on":     git(t, dir, "rev-parse", "--symbolic-full-name", "HEAD"),
		"refs":   git(t, dir, "for-each-ref", "--format=%(refname) %(objectname)", "refs/heads", "refs/tags"),
		"stash":  git(t, dir, "stash", "list", "--format=%H %gs"),
	}
	err := filepath.WalkDir(dir, func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			if entry != nil && entry.Name() == ".git" {
				return filepath.SkipDir
			}
			return err
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		content := ""
		if info.Mode()&fs.ModeSymlink != 0 {
			content, err = os.Readlink(path)
		} else {
			var read []byte
			read, err = os.ReadFile(path)
			content = string(read)
		}
		said["file "+strings.TrimPrefix(path, dir)] = fmt.Sprintf("%v %q", info.Mode()&(fs.ModeSymlink|0o100), content)
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return said
}

// workEveryWay leaves in dir one of each kind of work that is nowhere else.
func workEveryWay(t *testing.T, dir string) {
	t.Helper()

	commit := func(name, content, message string) {
		writeFile(t, filepath.Join(dir, name), content)
		git(t, dir, "add", name)
		git(t, dir, "commit", "-m", message)
	}
	git(t, dir, "checkout", "-b", "other")
	commit("other.txt", "other", "on another branch")
	git(t, dir, "tag", "-a", "noted", "-m", "an annotated tag")
	git(t, dir, "tag", "light")
	git(t, dir, "checkout", "-b", "feature", "origin/main")
	commit(".gitignore", "ignored.txt\nforced.txt\nintended.txt\n", "ignore")
	commit("removed.txt", "to be removed", "add a file")
	writeFile(t, filepath.Join(dir, "first.txt"), "stashed")
	git(t, dir, "stash", "push", "-m", "kept aside")
	writeFile(t, filepath.Join(dir, "first.txt"), "staged")
	git(t, dir, "add", "first.txt")
	writeFile(t, filepath.Join(dir, "first.txt"), "staged and then edited")
	writeFile(t, filepath.Join(dir, "forced.txt"), "added although ignored")
	git(t, dir, "add", "--force", "forced.txt")
	writeFile(t, filepath.Join(dir, "intended.txt"), "only intended")
	git(t, dir, "add", "--force", "--intent-to-add", "intended.txt")
	writeFile(t, filepath.Join(dir, "ignored.txt"), "never saved")
	writeFile(t, filepath.Join(dir, "new", "ünicode name.txt"), "untracked")
	writeFile(t, filepath.Join(dir, "run.sh"), "#!/bin/sh\n")
	if err := os.Chmod(filepath.Join(dir, "run.sh"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("first.txt", filepath.Join(dir, "link")); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(dir, "removed.txt")); err != nil {
		t.Fatal(err)
	}
}

func TestBoxedWorkComesBackOnAResume(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	workEveryWay(t, f.dir)
	want := described(t, f.dir)
	delete(want, "file /ignored.txt")

	f.resumeBoxed()

	if diff := cmp.Diff(want, described(t, f.dir)); diff != "" {
		t.Errorf("resumed folder (-want +got):\n%s", diff)
	}
	f.resumeBoxed()
	if diff := cmp.Diff(want, described(t, f.dir)); diff != "" {
		t.Errorf("folder resumed twice (-want +got):\n%s", diff)
	}
	git(t, f.dir, "fsck", "--connectivity-only")
}

func TestBoxedWorkOfALinkedWorktreeAndACleanCloneIsKept(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	git(t, f.dir, "worktree", "add", "--quiet", "--detach", filepath.Join(f.dir, "linked"))
	writeFile(t, filepath.Join(f.dir, "linked", "beside.txt"), "in a worktree")
	git(t, f.dir, "clone", "--quiet", f.repos.origin, filepath.Join(f.dir, "cloned"))
	git(t, filepath.Join(f.dir, "cloned"), "remote", "set-url", "origin", networkURL)
	if entry := ledgerEntries(t, f.repos.root)[0]; !entry.Boxed || entry.Start != git(t, f.repos.clone, "rev-parse", "origin/main") {
		t.Errorf("ledger entry = %+v, want it boxed with the commit it started from", entry)
	}

	f.resumeBoxed()
	f.resumeBoxed()

	beside := git(t, f.repos.clone, "log", "--format=%H", "--grep=in the worktree linked", boxedBranch)
	if got := git(t, f.repos.clone, "show", beside+":beside.txt"); got != "in a worktree" {
		t.Errorf("saved worktree file = %q", got)
	}
	if tracked := git(t, f.repos.clone, "ls-tree", "-r", "--name-only", boxedBranch+"^1"); strings.Contains(tracked, "cloned") || strings.Contains(tracked, "linked") {
		t.Errorf("saved files = %q, want none of the folders with a repository", tracked)
	}
}

func TestBoxedWorkIsKeptWhenHeadHasNoCommitOrIsInConflict(t *testing.T) {
	cases := map[string]func(t *testing.T, dir string){
		"a branch with no commit": func(t *testing.T, dir string) {
			git(t, dir, "checkout", "--orphan", "fresh")
			git(t, dir, "rm", "-rf", "--quiet", ".")
			writeFile(t, filepath.Join(dir, "only.txt"), "nothing committed yet")
		},
		"a conflicted merge": func(t *testing.T, dir string) {
			git(t, dir, "checkout", "-b", "one")
			writeFile(t, filepath.Join(dir, "first.txt"), "of one")
			git(t, dir, "commit", "-am", "one")
			git(t, dir, "checkout", "-b", "two", "origin/main")
			writeFile(t, filepath.Join(dir, "first.txt"), "of two")
			git(t, dir, "commit", "-am", "two")
			merge := exec.Command("git", "-C", dir, "merge", "one")
			if merge.Run() == nil {
				t.Fatal("the merge did not conflict")
			}
		},
		"an edit git was told not to look at": func(t *testing.T, dir string) {
			git(t, dir, "update-index", "--assume-unchanged", "first.txt")
			writeFile(t, filepath.Join(dir, "first.txt"), "hidden edit")
		},
	}
	for name, work := range cases {
		t.Run(name, func(t *testing.T) {
			f := newBoxedIn(t, newRepos(t))
			work(t, f.dir)
			want := contents(t, f.dir)

			f.resumeBoxed()

			got := contents(t, f.dir)
			for path, content := range want {
				if !strings.HasPrefix(path, ".git") && got[path] != content {
					t.Errorf("%s = %q, want %q", path, got[path], content)
				}
			}
		})
	}
}

func TestBoxedCommitsOnlyAReflogKnowsStaySaved(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	git(t, f.dir, "commit", "--allow-empty", "-m", "amended away")
	amended := git(t, f.dir, "rev-parse", "HEAD")
	git(t, f.dir, "commit", "--amend", "--allow-empty", "-m", "kept")
	git(t, f.dir, "checkout", "--quiet", "origin/main")

	f.resumeBoxed()
	f.resumeBoxed()

	git(t, f.repos.clone, "merge-base", "--is-ancestor", amended, "refs/heads/"+boxedBranch)
}

func TestBoxedSavedBranchChecksOutOnlyANote(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	writeFile(t, filepath.Join(f.dir, ".gitattributes"), "* filter=anything\n")
	writeFile(t, filepath.Join(f.dir, ".husky", "post-checkout"), "#!/bin/sh\n")

	f.shelve()

	if diff := cmp.Diff("SAVED-BY-DASH.txt", git(t, f.repos.clone, "ls-tree", "-r", "--name-only", boxedBranch)); diff != "" {
		t.Errorf("files of the saved branch (-want +got):\n%s", diff)
	}
	if got := git(t, f.repos.clone, "show", boxedBranch+"^1:.gitattributes"); got != "* filter=anything" {
		t.Errorf("saved .gitattributes = %q, want it below the note", got)
	}
}

func TestBoxedSaveKeepsThePreviousOne(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	writeFile(t, filepath.Join(f.dir, "note.txt"), "first")
	f.shelve()
	first := f.savedTip()
	f.dir = f.prepareBoxed()
	writeFile(t, filepath.Join(f.dir, "note.txt"), "second")

	f.shelve()

	git(t, f.repos.clone, "merge-base", "--is-ancestor", first, "refs/heads/"+boxedBranch)
	if got := git(t, f.repos.clone, "show", boxedBranch+"^1:note.txt"); got != "second" {
		t.Errorf("saved note = %q, want second", got)
	}
}

func TestBoxedCleanFolderDeletesTheEarlierSave(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	writeFile(t, filepath.Join(f.dir, "note.txt"), "soon dropped")
	f.shelve()
	f.dir = f.prepareBoxed()
	if err := os.Remove(filepath.Join(f.dir, "note.txt")); err != nil {
		t.Fatal(err)
	}

	f.shelve()

	if tip := f.savedTip(); tip != "" {
		t.Errorf("saved branch is at %s, want none", tip)
	}
}

func TestBoxedUntouchedCloneSavesNothing(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))

	if err := f.workspaces.Release(t.Context(), "task-1"); err != nil {
		t.Fatalf("Release() failed: %v", err)
	}

	if tip := f.savedTip(); tip != "" {
		t.Errorf("saved branch is at %s, want none", tip)
	}
	if entries := ledgerEntries(t, f.repos.root); len(entries) != 0 {
		t.Errorf("ledger = %v, want it empty", entries)
	}
}

func TestBoxedSaveFailsAndKeepsTheFolderThenSucceedsLater(t *testing.T) {
	cases := map[string]func(t *testing.T, f *boxedFixture) (undo func()){
		"the container engine is down": func(t *testing.T, f *boxedFixture) func() {
			f.containers.down = errors.New("the container engine does not answer")
			return func() { f.containers.down = nil }
		},
		"there is nothing to run containers with": func(t *testing.T, f *boxedFixture) func() {
			f.workspaces.Boxes = nil
			return func() { f.workspaces.Boxes = f.containers }
		},
		"the saved branch is checked out": func(t *testing.T, f *boxedFixture) func() {
			f.shelve()
			f.dir = f.prepareBoxed()
			git(t, f.repos.clone, "checkout", "--quiet", boxedBranch)
			return func() { git(t, f.repos.clone, "checkout", "--quiet", "main") }
		},
		"the saved branch is not the bench's envelope": func(t *testing.T, f *boxedFixture) func() {
			git(t, f.repos.clone, "branch", boxedBranch, "main")
			return func() { git(t, f.repos.clone, "branch", "-D", boxedBranch) }
		},
		"a repository in the folder has unpushed work": func(t *testing.T, f *boxedFixture) func() {
			inner := filepath.Join(f.dir, "inner")
			git(t, f.dir, "init", "--quiet", inner)
			git(t, inner, "commit", "--allow-empty", "-m", "nowhere else")
			return func() {
				if err := os.RemoveAll(inner); err != nil {
					t.Fatal(err)
				}
			}
		},
	}
	for name, breakIt := range cases {
		t.Run(name, func(t *testing.T) {
			f := newBoxedIn(t, newRepos(t))
			writeFile(t, filepath.Join(f.dir, "note.txt"), "work")
			undo := breakIt(t, f)

			if err := f.workspaces.Release(t.Context(), "task-1"); err == nil {
				t.Fatal("Release() succeeded, want it to fail")
			}
			if _, err := os.Stat(filepath.Join(f.dir, "note.txt")); err != nil {
				t.Errorf("the work is gone: %v", err)
			}
			if entries := ledgerEntries(t, f.repos.root); len(entries) != 1 || !entries[0].Boxed || entries[0].Disposable {
				t.Errorf("ledger = %+v, want the boxed entry kept", entries)
			}

			undo()
			if err := f.workspaces.Release(t.Context(), "task-1"); err != nil {
				t.Fatalf("Release() later failed: %v", err)
			}
			if got := git(t, f.repos.clone, "show", boxedBranch+"^1:note.txt"); got != "work" {
				t.Errorf("saved note = %q, want work", got)
			}
		})
	}
}

func TestBoxedCloneHoldsNothingOfTheBenchClone(t *testing.T) {
	r := newRepos(t)
	const token = "fake-token-in-the-remote-url"
	git(t, r.clone, "checkout", "--quiet", "-b", "unshared-branch")
	writeFile(t, filepath.Join(r.clone, "unshared.txt"), "unshared-branch-content")
	git(t, r.clone, "add", "unshared.txt")
	git(t, r.clone, "commit", "-m", "unshared-commit-message")
	unshared := git(t, r.clone, "rev-parse", "HEAD")
	git(t, r.clone, "tag", "-a", "unshared-tag", "-m", "unshared-tag-message")
	writeFile(t, filepath.Join(r.clone, "unshared.txt"), "unshared-stash-content")
	git(t, r.clone, "stash", "push", "-m", "unshared-stash-message")
	git(t, r.clone, "checkout", "--quiet", "main")
	writeFile(t, filepath.Join(r.clone, ".git", "hooks", "post-checkout"), "#!/bin/sh\n# unshared-hook\n")
	git(t, r.clone, "config", "user.signingkey", "unshared-config-value")
	git(t, r.clone, "remote", "add", "unshared-remote", "https://"+token+"@example.invalid/unshared.git")

	f := newBoxedIn(t, r)

	if got := git(t, f.dir, "remote", "get-url", "origin"); got != "https://github.com/owner/repo.git" {
		t.Errorf("origin = %s, want the GitHub address", got)
	}
	if got := git(t, f.dir, "for-each-ref", "--format=%(refname)"); got != "refs/remotes/origin/HEAD\nrefs/remotes/origin/main" {
		t.Errorf("refs = %q, want only those of the default branch", got)
	}
	if exec.Command("git", "-C", f.dir, "cat-file", "-e", unshared).Run() == nil {
		t.Error("the new clone holds a unshared commit")
	}
	everything := git(t, f.dir, "cat-file", "--batch-all-objects", "--batch")
	err := filepath.WalkDir(f.dir, func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		content, err := os.ReadFile(path)
		everything += path + "\n" + string(content)
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, secret := range []string{"unshared", token, r.clone, r.origin} {
		if strings.Contains(everything, secret) {
			t.Errorf("the new folder holds %q", secret)
		}
	}
	if _, err := os.Stat(filepath.Join(f.dir, ".git", "objects", "info", "alternates")); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("alternates = %v, want none", err)
	}
}

func TestBoxedCloneOfAShallowClone(t *testing.T) {
	r := newRepos(t)
	r.push("second.txt", "two")
	if err := os.RemoveAll(r.clone); err != nil {
		t.Fatal(err)
	}
	git(t, filepath.Dir(r.clone), "clone", "--depth=1", "file://"+r.origin, r.clone)
	f := newBoxedIn(t, r)
	if got := git(t, f.dir, "rev-parse", "--is-shallow-repository"); got != "true" {
		t.Errorf("is shallow = %s, want true", got)
	}
	writeFile(t, filepath.Join(f.dir, "note.txt"), "shallow work")

	f.resumeBoxed()

	if got := read(t, filepath.Join(f.dir, "note.txt")); got != "shallow work" {
		t.Errorf("note = %q, want shallow work", got)
	}
}

func read(t *testing.T, path string) string {
	t.Helper()

	content, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(content)
}

func TestBoxedTaskWithoutARepositoryGetsAnEmptyFolder(t *testing.T) {
	r := newRepos(t)
	workspaces := r.workspaces(gitHubURL)

	dir, err := workspaces.PrepareBoxed(t.Context(), assignment("task-1", nil))
	if err != nil {
		t.Fatalf("PrepareBoxed() failed: %v", err)
	}

	if entries, err := os.ReadDir(dir); err != nil || len(entries) != 0 {
		t.Errorf("ReadDir() = %v, %v, want an empty folder", entries, err)
	}
	if err := workspaces.Release(t.Context(), "task-1"); err != nil {
		t.Fatalf("Release() failed: %v", err)
	}
	if _, err := os.Stat(dir); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("Stat() = %v, want the folder gone", err)
	}
}

func TestBoxedTaskWithoutACloneAnswersErrNoClone(t *testing.T) {
	r := newRepos(t)
	workspaces := r.workspaces(gitHubURL)
	workspaces.Boxes = &localContainers{}

	_, err := workspaces.PrepareBoxed(t.Context(), chatAssignment("task-1"))

	if !errors.Is(err, tasks.ErrNoClone) {
		t.Errorf("PrepareBoxed() = %v, want ErrNoClone", err)
	}
	if entries := ledgerEntries(t, r.root); len(entries) != 0 {
		t.Errorf("ledger = %v, want it empty", entries)
	}
}

func TestBoxedResumeReusesTheFolderThatIsThere(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	writeFile(t, filepath.Join(f.dir, "note.txt"), "still here")

	again := f.prepareBoxed()

	if again != f.dir || !slices.Equal(f.containers.ran, []string{"make"}) {
		t.Errorf("PrepareBoxed() = %s after runs %v, want the same folder and no further run", again, f.containers.ran)
	}
}

func TestBoxedWorkNeverRunsOnTheHost(t *testing.T) {
	t.Run("a host run refuses the boxed folder", func(t *testing.T) {
		f := newBoxedIn(t, newRepos(t))

		_, err := f.workspaces.Prepare(t.Context(), chatAssignment("task-1"))

		if !errors.Is(err, tasks.ErrBoxedFolder) {
			t.Errorf("Prepare() = %v, want ErrBoxedFolder", err)
		}
	})
	t.Run("a host resume refuses the boxed saved work", func(t *testing.T) {
		f := newBoxedIn(t, newRepos(t))
		writeFile(t, filepath.Join(f.dir, "note.txt"), "work")
		if err := f.workspaces.Release(t.Context(), "task-1"); err != nil {
			t.Fatalf("Release() failed: %v", err)
		}

		_, err := f.workspaces.Prepare(t.Context(), chatAssignment("task-1"))

		if !errors.Is(err, tasks.ErrBoxedFolder) {
			t.Errorf("Prepare() = %v, want ErrBoxedFolder", err)
		}
	})
	t.Run("a boxed run refuses a host folder", func(t *testing.T) {
		f := newBoxedIn(t, newRepos(t))
		if _, err := f.workspaces.Prepare(t.Context(), chatAssignment("task-2")); err != nil {
			t.Fatalf("Prepare() failed: %v", err)
		}

		_, err := f.workspaces.PrepareBoxed(t.Context(), chatAssignment("task-2"))

		if !errors.Is(err, tasks.ErrHostFolder) {
			t.Errorf("PrepareBoxed() = %v, want ErrHostFolder", err)
		}
	})
}
