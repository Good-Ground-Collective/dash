package tasks_test

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const savedRef = "dash-task/task-1"

func writeFile(t *testing.T, path, content string) {
	t.Helper()

	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

// printed is what git printed on standard output, untrimmed.
func printed(t *testing.T, dir string, args ...string) string {
	t.Helper()

	output, err := exec.Command("git", append([]string{"-C", dir}, args...)...).Output()
	if err != nil {
		t.Fatalf("git %v in %s: %v", args, dir, err)
	}
	return string(output)
}

// filesOf answers the files a commit has that differ from the origin's main,
// with what they hold.
func filesOf(t *testing.T, clone, commit string) map[string]string {
	t.Helper()

	listed := printed(t, clone, "diff", "--name-only", "-z", "--no-renames", "--ignore-submodules=all", "--diff-filter=AM", "refs/remotes/origin/main", commit)
	files := map[string]string{}
	for path := range strings.SplitSeq(listed, "\x00") {
		if path != "" {
			files[path] = printed(t, clone, "cat-file", "blob", commit+":"+path)
		}
	}
	return files
}

// chatFixture is a chat with a worktree of the clone.
type chatFixture struct {
	t          *testing.T
	repos      *repos
	workspaces *tasks.GitWorkspaces
	dir        string
}

func chatAssignment(taskID string) standards.TaskAssignedV1 {
	task := assignment(taskID, new("owner/repo"))
	task.Payload.Kind, task.Payload.ClaimID = "chat", "claim-"+taskID
	return task
}

func newChatFixture(t *testing.T) *chatFixture {
	t.Helper()

	r := newRepos(t)
	r.record("session-1", "owner/repo", r.clone)
	f := &chatFixture{t: t, repos: r, workspaces: r.workspaces(gitHubURL)}
	f.dir = f.prepare("task-1")
	return f
}

func (f *chatFixture) prepare(taskID string) string {
	f.t.Helper()

	dir, err := f.workspaces.Prepare(f.t.Context(), chatAssignment(taskID))
	if err != nil {
		f.t.Fatalf("Prepare(%s) failed: %v", taskID, err)
	}
	return dir
}

func (f *chatFixture) write(name, content string) {
	f.t.Helper()
	writeFile(f.t, filepath.Join(f.dir, name), content)
}

func (f *chatFixture) commit(dir, name, content string) string {
	f.t.Helper()

	writeFile(f.t, filepath.Join(dir, name), content)
	git(f.t, dir, "add", "-f", name)
	git(f.t, dir, "commit", "-m", "add "+name)
	return git(f.t, dir, "rev-parse", "HEAD")
}

func (f *chatFixture) release() {
	f.t.Helper()

	if err := f.workspaces.Release(f.t.Context(), "task-1"); err != nil {
		f.t.Fatalf("Release() failed: %v", err)
	}
	f.wantGone()
}

// shelve saves the chat's work and removes its folder, keeping the chat.
func (f *chatFixture) shelve() {
	f.t.Helper()

	if err := f.workspaces.Shelve(f.t.Context(), "task-1"); err != nil {
		f.t.Fatalf("Shelve() failed: %v", err)
	}
	f.wantGone()
}

func (f *chatFixture) wantGone() {
	f.t.Helper()

	if _, err := os.Lstat(f.dir); !errors.Is(err, fs.ErrNotExist) {
		f.t.Errorf("Lstat(%s) = %v, want the folder gone", f.dir, err)
	}
}

func (f *chatFixture) wantKept(why string) {
	f.t.Helper()

	err := f.workspaces.Release(f.t.Context(), "task-1")

	if err == nil || !strings.Contains(err.Error(), why) {
		f.t.Errorf("Release() = %v, want an error saying %q", err, why)
	}
	if _, err := os.Lstat(f.dir); err != nil {
		f.t.Errorf("Lstat(%s) = %v, want the folder kept", f.dir, err)
	}
	if entries := ledgerEntries(f.t, f.repos.root); len(entries) != 1 || entries[0].Disposable {
		f.t.Errorf("ledger = %+v, want the entry kept, not disposable", entries)
	}
}

func (f *chatFixture) saved() map[string]string {
	f.t.Helper()
	return filesOf(f.t, f.repos.clone, savedRef)
}

func (f *chatFixture) savedBranches() []string {
	f.t.Helper()
	return strings.Fields(git(f.t, f.repos.clone, "for-each-ref", "--format=%(refname:short)", "refs/heads/dash-task"))
}

// savedRefs are the saved branches and then the refs of left behind commits.
func (f *chatFixture) savedRefs() []string {
	f.t.Helper()
	return append(f.savedBranches(), strings.Fields(git(f.t, f.repos.clone, "for-each-ref", "--format=%(refname)", "refs/dash-task"))...)
}

// reached says whether a branch of the clone reaches the commit.
func (f *chatFixture) reached(commit string) bool {
	f.t.Helper()
	return git(f.t, f.repos.clone, "branch", "--contains", commit, "--format=%(refname)") != ""
}

func TestGitWorkspacesSavesWhatAWorktreeHoldsBeforeRemovingIt(t *testing.T) {
	big := strings.Repeat("0123456789abcdef", 1<<19)
	cases := []struct {
		name    string
		arrange func(t *testing.T, f *chatFixture)
		want    map[string]string
	}{
		{name: "changed and untracked files and a detached commit", want: map[string]string{"committed.txt": "committed work", "first.txt": "changed", "unpushed.txt": unpushed},
			arrange: func(t *testing.T, f *chatFixture) { leaveWork(t, f.dir) }},
		{name: "not the ignored files", want: map[string]string{".gitignore": "*.env\n"},
			arrange: func(_ *testing.T, f *chatFixture) {
				f.write(".gitignore", "*.env\n")
				f.write("secret.env", "ignored secret")
			}},
		{name: "odd file names", want: map[string]string{" lead": "1", "new\nline": "2", "ünï": "3", "-x": "4", ":(top)y": "5"},
			arrange: func(_ *testing.T, f *chatFixture) {
				for name, content := range map[string]string{" lead": "1", "new\nline": "2", "ünï": "3", "-x": "4", ":(top)y": "5"} {
					f.write(name, content)
				}
			}},
		{name: "a large untracked file", want: map[string]string{"big": big},
			arrange: func(_ *testing.T, f *chatFixture) { f.write("big", big) }},
		{name: "a same-size edit made in the same second as the index", want: map[string]string{"first.txt": "two"},
			arrange: func(t *testing.T, f *chatFixture) {
				git(t, f.repos.clone, "config", "core.trustctime", "false")
				git(t, f.repos.clone, "config", "core.checkStat", "minimal")
				written := time.Now().Add(-time.Hour).Truncate(time.Second)
				path := filepath.Join(f.dir, "first.txt")
				setTime := func(path string) {
					if err := os.Chtimes(path, written, written); err != nil {
						t.Fatal(err)
					}
				}
				setTime(path)
				git(t, f.dir, "update-index", "--refresh")
				f.write("first.txt", "two")
				setTime(path)
				setTime(git(t, f.dir, "rev-parse", "--path-format=absolute", "--git-path", "index"))
			}},
		{name: "edits the index says not to look at", want: map[string]string{"assumed": "edited", "skipped": "edited"},
			arrange: func(t *testing.T, f *chatFixture) {
				f.commit(f.dir, "assumed", "was")
				f.commit(f.dir, "skipped", "was")
				git(t, f.dir, "update-index", "--assume-unchanged", "assumed")
				git(t, f.dir, "update-index", "--skip-worktree", "skipped")
				f.write("assumed", "edited")
				f.write("skipped", "edited")
			}},
		{name: "a missing index", want: map[string]string{"unpushed.txt": unpushed},
			arrange: func(t *testing.T, f *chatFixture) {
				f.write("unpushed.txt", unpushed)
				if err := os.Remove(git(t, f.dir, "rev-parse", "--path-format=absolute", "--git-path", "index")); err != nil {
					t.Fatal(err)
				}
			}},
		{name: "a locked index", want: map[string]string{"unpushed.txt": unpushed},
			arrange: func(t *testing.T, f *chatFixture) {
				f.write("unpushed.txt", unpushed)
				writeFile(t, git(t, f.dir, "rev-parse", "--path-format=absolute", "--git-path", "index.lock"), "")
			}},
		{name: "a bench with no git identity", want: map[string]string{"unpushed.txt": unpushed},
			arrange: func(t *testing.T, f *chatFixture) {
				f.write("unpushed.txt", unpushed)
				writeFile(t, os.Getenv("GIT_CONFIG_GLOBAL"), "[user]\n\tuseConfigOnly = true\n")
			}},
		{name: "a branch with no commit yet", want: map[string]string{"first.txt": "one", "unpushed.txt": unpushed},
			arrange: func(t *testing.T, f *chatFixture) {
				git(t, f.dir, "checkout", "--orphan", "fresh")
				f.write("unpushed.txt", unpushed)
			}},
		{name: "read-only folders", want: map[string]string{"locked/in/file": "kept"},
			arrange: func(t *testing.T, f *chatFixture) {
				f.write("locked/in/file", "kept")
				for _, dir := range []string{"locked/in", "locked"} {
					if err := os.Chmod(filepath.Join(f.dir, dir), 0o500); err != nil {
						t.Fatal(err)
					}
				}
			}},
		{name: "a folder nobody may list", want: map[string]string{"closed/file": "kept"},
			arrange: func(t *testing.T, f *chatFixture) {
				f.write("closed/file", "kept")
				if err := os.Chmod(filepath.Join(f.dir, "closed"), 0); err != nil {
					t.Fatal(err)
				}
			}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newChatFixture(t)
			tc.arrange(t, f)

			f.release()

			got := f.saved()
			if tc.name == "a branch with no commit yet" {
				got["first.txt"] = git(t, f.repos.clone, "cat-file", "blob", savedRef+":first.txt")
			}
			if diff := cmp.Diff(tc.want, got); diff != "" {
				t.Errorf("saved files (-want +got):\n%s", diff)
			}
			if entries := ledgerEntries(t, f.repos.root); len(entries) != 0 {
				t.Errorf("ledger = %v, want it empty", entries)
			}
		})
	}
}

func TestGitWorkspacesLeavesNoBranchWhenThereIsNothingToSave(t *testing.T) {
	cases := []struct {
		name    string
		arrange func(t *testing.T, f *chatFixture)
	}{
		{name: "an untouched worktree", arrange: func(*testing.T, *chatFixture) {}},
		{name: "only ignored files", arrange: func(t *testing.T, f *chatFixture) {
			writeFile(t, filepath.Join(f.repos.clone, ".git", "info", "exclude"), "*.log\n")
			f.write("run.log", "noise")
		}},
		{name: "commits on a branch", arrange: func(t *testing.T, f *chatFixture) {
			git(t, f.dir, "checkout", "-b", "feature")
			f.commit(f.dir, "work", "work")
		}},
		{name: "a sparse checkout", arrange: func(t *testing.T, f *chatFixture) {
			git(t, f.dir, "sparse-checkout", "set", "--no-cone", "/nothing")
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newChatFixture(t)
			tc.arrange(t, f)

			f.release()

			if got := f.savedBranches(); len(got) != 0 {
				t.Errorf("saved branches = %v, want none", got)
			}
		})
	}
}

func TestGitWorkspacesSavesASparseCheckoutWithoutDeletingWhatItLeftOut(t *testing.T) {
	f := newChatFixture(t)
	git(t, f.dir, "sparse-checkout", "set", "--no-cone", "/nothing")
	f.write("unpushed.txt", unpushed)

	f.release()

	if got := git(t, f.repos.clone, "cat-file", "blob", savedRef+":first.txt"); got != "one" {
		t.Errorf("first.txt on the saved branch = %q, want it still there", got)
	}
}

func TestGitWorkspacesSavesTheStagedVersionOfAFileToo(t *testing.T) {
	f := newChatFixture(t)
	f.write("first.txt", "staged")
	git(t, f.dir, "add", "first.txt")
	f.write("first.txt", "in the file")

	f.release()

	branches := f.savedBranches()
	if len(branches) != 2 {
		t.Fatalf("saved branches = %v, want the saved branch and one beside it", branches)
	}
	got := []string{f.saved()["first.txt"], filesOf(t, f.repos.clone, branches[1])["first.txt"]}
	if diff := cmp.Diff([]string{"in the file", "staged"}, got); diff != "" {
		t.Errorf("first.txt on the branches (-want +got):\n%s", diff)
	}
}

// conflict leaves the chat in a merge that conflicts in each of names, has also
// merged merged.txt, and has the other side on a branch of the clone.
func (f *chatFixture) conflict(names ...string) {
	f.t.Helper()

	commit := func(content string) {
		for _, name := range names {
			f.write(name, content)
		}
		git(f.t, f.dir, "add", "-A")
		git(f.t, f.dir, "commit", "-m", content)
	}
	git(f.t, f.dir, "checkout", "--detach")
	f.write("merged.txt", "merged")
	commit("theirs")
	git(f.t, f.dir, "branch", "other")
	git(f.t, f.dir, "checkout", "--detach", "refs/remotes/origin/main")
	commit("ours")
	if printed, err := exec.Command("git", "-C", f.dir, "merge", "other").CombinedOutput(); err == nil {
		f.t.Fatalf("git merge = %s, want a conflict", printed)
	}
}

// wantBeside checks the files by which the branch beside the saved one differs
// from it, as git names them, and that there is no such branch for none.
func (f *chatFixture) wantBeside(want map[string]string) {
	f.t.Helper()

	branches := f.savedBranches()
	got := map[string]string{}
	for _, branch := range branches[1:] {
		listed := strings.Split(printed(f.t, f.repos.clone, "diff", "--name-status", "-z", "--no-renames", savedRef, branch), "\x00")
		for i := 0; i+1 < len(listed); i += 2 {
			content := ""
			if listed[i] != "D" {
				content = printed(f.t, f.repos.clone, "cat-file", "blob", branch+":"+listed[i+1])
			}
			got[listed[i]+" "+listed[i+1]] = content
		}
	}
	if diff := cmp.Diff(want, got, cmpopts.EquateEmpty()); diff != "" {
		f.t.Errorf("files that differ on the branches %v (-want +got):\n%s", branches, diff)
	}
}

func TestGitWorkspacesSavesTheStagedVersionOfAFileDuringAConflict(t *testing.T) {
	odd := []string{" lead", "new\nline", ":colon", ":(top)x", "*", "[a]", "-x", "ünï"}
	for i := range 150 {
		odd = append(odd, fmt.Sprintf("many/%03d", i))
	}
	stageThenDelete := func(t *testing.T, f *chatFixture) {
		f.write("extra.txt", "staged")
		git(t, f.dir, "add", "extra.txt")
		removeAll(t, filepath.Join(f.dir, "extra.txt"))
	}
	cases := []struct {
		name       string
		conflicted []string
		arrange    func(t *testing.T, f *chatFixture)
		want       map[string]string
	}{
		{name: "nothing staged but what git merged", arrange: func(*testing.T, *chatFixture) {}},
		{name: "an untracked file", arrange: func(_ *testing.T, f *chatFixture) { f.write("notes.txt", "notes") }},
		{name: "an unstaged edit of a file git did not merge", conflicted: []string{"second.txt"},
			arrange: func(_ *testing.T, f *chatFixture) { f.write("first.txt", "edited") }},
		{name: "a file staged and then deleted", arrange: stageThenDelete,
			want: map[string]string{"A extra.txt": "staged"}},
		{name: "a file staged and then changed", want: map[string]string{"M extra.txt": "staged"},
			arrange: func(t *testing.T, f *chatFixture) {
				f.write("extra.txt", "staged")
				git(t, f.dir, "add", "extra.txt")
				f.write("extra.txt", "in the file")
			}},
		{name: "a merged file staged with another content and put back", want: map[string]string{"M merged.txt": "staged"},
			arrange: func(t *testing.T, f *chatFixture) {
				f.write("merged.txt", "staged")
				git(t, f.dir, "add", "merged.txt")
				f.write("merged.txt", "merged")
			}},
		{name: "many oddly named conflicts, some deleted in the folder", conflicted: odd, want: map[string]string{"A extra.txt": "staged"},
			arrange: func(t *testing.T, f *chatFixture) {
				stageThenDelete(t, f)
				for i := 0; i < len(odd); i += 2 {
					removeAll(t, filepath.Join(f.dir, odd[i]))
				}
			}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newChatFixture(t)
			conflicted := tc.conflicted
			if conflicted == nil {
				conflicted = []string{"first.txt"}
			}
			f.conflict(conflicted...)
			tc.arrange(t, f)

			f.release()

			f.wantBeside(tc.want)
		})
	}
}

func TestGitWorkspacesAddsNoBranchForPathsTheStagedTreeOnlyLacksOrHasAsTheHeadDoes(t *testing.T) {
	cases := []struct {
		name    string
		arrange func(t *testing.T, f *chatFixture)
	}{
		{name: "an untracked file", arrange: func(_ *testing.T, f *chatFixture) { f.write("notes.txt", "notes") }},
		{name: "an unstaged edit of another file", arrange: func(_ *testing.T, f *chatFixture) { f.write("first.txt", "edited") }},
		{name: "a file renamed and not staged", arrange: func(t *testing.T, f *chatFixture) {
			if err := os.Rename(filepath.Join(f.dir, "first.txt"), filepath.Join(f.dir, "renamed.txt")); err != nil {
				t.Fatal(err)
			}
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newChatFixture(t)
			f.write("added.txt", "added")
			git(t, f.dir, "add", "added.txt")
			tc.arrange(t, f)

			f.release()

			if diff := cmp.Diff([]string{savedRef}, f.savedBranches()); diff != "" {
				t.Errorf("saved branches (-want +got):\n%s", diff)
			}
		})
	}
}

func TestGitWorkspacesSavesAStagedSubmoduleTheConfigIgnores(t *testing.T) {
	f := newChatFixture(t)
	head := git(t, f.dir, "rev-parse", "HEAD")
	git(t, f.repos.clone, "config", "diff.ignoreSubmodules", "all")
	writeFile(t, filepath.Join(f.repos.clone, ".gitmodules"), "[submodule \"module\"]\n\tpath = module\n\turl = ./module\n\tignore = all\n")
	git(t, f.dir, "update-index", "--add", "--cacheinfo", "160000,"+head+",module")

	f.release()

	branches := f.savedBranches()
	if len(branches) != 1 {
		t.Fatalf("saved branches = %v, want the one with the staged version", branches)
	}
	if got := git(t, f.repos.clone, "rev-parse", branches[0]+":module"); got != head {
		t.Errorf("module on %s = %s, want the staged commit %s", branches[0], got, head)
	}
}

func TestGitWorkspacesSavesTheStagedVersionOfAFileDuringASubmoduleConflict(t *testing.T) {
	f := newChatFixture(t)
	inner := newInnerRepository(t)
	start := git(t, inner, "rev-parse", "HEAD")
	theirs := f.commit(inner, "theirs", "theirs")
	git(t, inner, "checkout", "--detach", start)
	ours := f.commit(inner, "ours", "ours")
	git(t, inner, "branch", "ours")
	git(t, inner, "branch", "theirs", theirs)
	git(t, f.dir, "submodule", "add", inner, "module")
	module := filepath.Join(f.dir, "module")
	bump := func(commit string) {
		git(t, module, "checkout", "--detach", commit)
		git(t, f.dir, "add", "module")
		git(t, f.dir, "commit", "-m", "module at "+commit)
	}
	bump(start)
	base := git(t, f.dir, "rev-parse", "HEAD")
	bump(theirs)
	git(t, f.dir, "branch", "other")
	git(t, f.dir, "checkout", "--detach", base)
	bump(ours)
	if printed, err := exec.Command("git", "-C", f.dir, "merge", "other").CombinedOutput(); err == nil {
		t.Fatalf("git merge = %s, want a conflict", printed)
	}
	f.write("extra.txt", "staged")
	git(t, f.dir, "add", "extra.txt")
	removeAll(t, filepath.Join(f.dir, "extra.txt"))

	f.release()

	f.wantBeside(map[string]string{"A extra.txt": "staged"})
}

func TestGitWorkspacesSavesAnUnfinishedOperation(t *testing.T) {
	cases := []struct {
		name    string
		command []string
	}{
		{name: "a merge with a conflict", command: []string{"merge", "other"}},
		{name: "a rebase stopped half way", command: []string{"rebase", "other"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newChatFixture(t)
			git(t, f.dir, "checkout", "--detach")
			other := f.commit(f.dir, "first.txt", "theirs")
			git(t, f.dir, "branch", "other", other)
			git(t, f.dir, "checkout", "--detach", "refs/remotes/origin/main")
			ours := f.commit(f.dir, "first.txt", "ours")
			command := append([]string{"-C", f.dir}, tc.command...)
			if printed, err := exec.Command("git", command...).CombinedOutput(); err == nil {
				t.Fatalf("git %v = %s, want a conflict", tc.command, printed)
			}

			f.release()

			if !f.reached(ours) {
				t.Errorf("no branch reaches %s, the commit the worktree was on", ours)
			}
			if got := f.saved()["first.txt"]; !strings.Contains(got, "<<<<<<<") {
				t.Errorf("first.txt on the saved branch = %q, want the conflict", got)
			}
		})
	}
}

func TestGitWorkspacesSavesAListingLongerThanAMegabyte(t *testing.T) {
	f := newChatFixture(t)
	const count = 5500
	for i := range count {
		f.write(fmt.Sprintf("many/%s-%05d", strings.Repeat("n", 200), i), "")
	}

	f.release()

	listed := printed(t, f.repos.clone, "ls-tree", "-r", "-z", "--name-only", savedRef, "many")
	if got := strings.Count(listed, "\x00"); got != count {
		t.Errorf("saved %d files, want %d", got, count)
	}
}

func TestGitWorkspacesSavesWithoutRunningAnythingFromTheRepository(t *testing.T) {
	f := newChatFixture(t)
	ran := t.TempDir()
	program := filepath.Join(t.TempDir(), "mark")
	writeFile(t, program, "#!/bin/sh\ntouch "+ran+"/\"$(basename \"$0\")-$1\"\ncat\nexit 1\n")
	if err := os.Chmod(program, 0o700); err != nil {
		t.Fatal(err)
	}
	inner := newInnerRepository(t)
	git(t, f.dir, "submodule", "add", inner, "module")
	git(t, f.dir, "commit", "-m", "add a module")
	git(t, f.dir, "clone", inner, "embedded")
	f.write(".gitattributes", "* filter=mark\n")
	f.write("unpushed.txt", unpushed)
	hooks := t.TempDir()
	for _, name := range []string{"pre-commit", "reference-transaction", "post-index-change", "post-checkout", "fsmonitor"} {
		content, err := os.ReadFile(program)
		if err != nil {
			t.Fatal(err)
		}
		writeFile(t, filepath.Join(hooks, name), string(content))
		if err := os.Chmod(filepath.Join(hooks, name), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	configure := func(dir string) {
		for _, setting := range [][2]string{
			{"core.hooksPath", hooks}, {"core.fsmonitor", filepath.Join(hooks, "fsmonitor")},
			{"commit.gpgSign", "true"}, {"gpg.program", program},
			{"filter.mark.clean", program + " clean"}, {"filter.mark.smudge", program + " smudge"},
			{"filter.mark.process", program + " process"}, {"filter.mark.required", "true"},
			{"hook.marked.command", program + " hook"}, {"hook.marked.event", "reference-transaction"},
		} {
			git(t, dir, "config", setting[0], setting[1])
		}
	}
	for _, dir := range []string{filepath.Join(f.dir, "module"), filepath.Join(f.dir, "embedded"), f.repos.clone} {
		configure(dir)
		writeFile(t, filepath.Join(git(t, dir, "rev-parse", "--path-format=absolute", "--git-common-dir"), "info", "attributes"), "* filter=mark\n")
	}

	f.release()

	marks, err := os.ReadDir(ran)
	if err != nil || len(marks) != 0 {
		t.Errorf("programs of the repository that ran = %v, %v; want none", marks, err)
	}
	if got := git(t, f.repos.clone, "-c", "core.hooksPath=/dev/null", "-c", "filter.mark.required=false", "cat-file", "blob", savedRef+":unpushed.txt"); got != unpushed {
		t.Errorf("saved unpushed.txt = %q, want %q", got, unpushed)
	}
}

// newInnerRepository is a repository to add to a task's folder, as a
// submodule or a clone.
func newInnerRepository(t *testing.T) string {
	t.Helper()

	dir := filepath.Join(t.TempDir(), "inner")
	writeFile(t, filepath.Join(dir, "inside.txt"), "inside")
	git(t, dir, "init")
	git(t, dir, "add", "inside.txt")
	git(t, dir, "commit", "-m", "inside")
	return dir
}

func TestGitWorkspacesRemovesARepositoryInsideTheFolderOnlyWhenItHoldsNothingOfItsOwn(t *testing.T) {
	cases := []struct {
		name  string
		spoil func(f *chatFixture, inner string)
		// kept is what the error says, or empty when the folder goes.
		kept string
	}{
		{name: "a clean one", spoil: func(*chatFixture, string) {}},
		{name: "one with an untracked file", kept: "uncommitted work", spoil: func(f *chatFixture, inner string) {
			writeFile(f.t, filepath.Join(inner, "new"), "new")
		}},
		{name: "one with a staged change", kept: "uncommitted work", spoil: func(f *chatFixture, inner string) {
			writeFile(f.t, filepath.Join(inner, "inside.txt"), "staged")
			git(f.t, inner, "add", "inside.txt")
			writeFile(f.t, filepath.Join(inner, "inside.txt"), "inside")
		}},
		{name: "one with an unpushed commit", kept: "not pushed", spoil: func(f *chatFixture, inner string) {
			f.commit(inner, "new", "new")
		}},
		{name: "one with a stash", kept: "not pushed", spoil: func(f *chatFixture, inner string) {
			writeFile(f.t, filepath.Join(inner, "inside.txt"), "stashed")
			git(f.t, inner, "stash")
		}},
	}
	kinds := []struct {
		name string
		add  func(f *chatFixture, origin string)
	}{
		{name: "submodule", add: func(f *chatFixture, origin string) {
			git(f.t, f.dir, "submodule", "add", origin, "inner")
			git(f.t, f.dir, "commit", "-m", "add the submodule")
		}},
		{name: "clone", add: func(f *chatFixture, origin string) { git(f.t, f.dir, "clone", origin, "inner") }},
	}
	for _, kind := range kinds {
		for _, tc := range cases {
			t.Run(kind.name+", "+tc.name, func(t *testing.T) {
				f := newChatFixture(t)
				kind.add(f, newInnerRepository(t))
				tc.spoil(f, filepath.Join(f.dir, "inner"))
				f.write("unpushed.txt", unpushed)

				if tc.kept != "" {
					f.wantKept(tc.kept)
					return
				}
				f.release()
				if got := f.saved()["unpushed.txt"]; got != unpushed {
					t.Errorf("saved unpushed.txt = %q, want %q", got, unpushed)
				}
			})
		}
	}
}

func TestGitWorkspacesKeepsAFolderWithFilesWhereASubmoduleWasNeverCheckedOut(t *testing.T) {
	f := newChatFixture(t)
	git(t, f.dir, "update-index", "--add", "--cacheinfo", "160000,"+git(t, f.dir, "rev-parse", "HEAD")+",inner")
	f.write("inner/stray", "stray")

	f.wantKept("holds files but is no repository")
}

func TestGitWorkspacesSavesTheWorktreesInsideAFolderOnTheirOwnBranches(t *testing.T) {
	f := newChatFixture(t)
	writeFile(t, filepath.Join(f.repos.clone, ".git", "info", "exclude"), ".claude/\n")
	onBranch := filepath.Join(f.dir, ".claude", "worktrees", "7")
	detached := filepath.Join(f.dir, "shown here")
	git(t, f.dir, "worktree", "add", "-b", "ticket-7", onBranch)
	git(t, f.dir, "worktree", "add", "--detach", detached)
	writeFile(t, filepath.Join(onBranch, "dirty"), "dirty")
	commit := f.commit(detached, "done", "done")

	f.release()

	want := []string{savedRef + "-worktree-claude-worktrees-7", savedRef + "-worktree-shown-here"}
	if diff := cmp.Diff(want, f.savedBranches()); diff != "" {
		t.Fatalf("saved branches (-want +got):\n%s", diff)
	}
	if got := filesOf(t, f.repos.clone, want[0]); got["dirty"] != "dirty" {
		t.Errorf("files on %s = %v, want the uncommitted one", want[0], got)
	}
	if !f.reached(commit) {
		t.Errorf("no branch reaches %s, committed on the detached worktree", commit)
	}
	if diff := cmp.Diff([]string{f.repos.clone}, f.repos.worktrees()); diff != "" {
		t.Errorf("worktree list (-want +got):\n%s", diff)
	}
}

func TestGitWorkspacesKeepsTheCommitsOfAnEarlierSave(t *testing.T) {
	cases := []struct {
		name string
		// again changes the resumed folder before the second save.
		again func(t *testing.T, f *chatFixture)
		want  map[string]string
		// branches is how many saved branches the two saves leave.
		branches int
	}{
		{name: "unchanged", branches: 1, want: map[string]string{"work": "first"}, again: func(*testing.T, *chatFixture) {}},
		{name: "advanced", branches: 2, want: map[string]string{"work": "second"}, again: func(_ *testing.T, f *chatFixture) { f.write("work", "second") }},
		{name: "diverged", branches: 2, want: map[string]string{"other": "other"}, again: func(t *testing.T, f *chatFixture) {
			removeAll(t, filepath.Join(f.dir, "work"))
			f.write("other", "other")
		}},
		{name: "superseded", branches: 1, again: func(t *testing.T, f *chatFixture) {
			git(t, f.dir, "checkout", "-b", "finished")
			f.commit(f.dir, "work", "first")
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newChatFixture(t)
			f.write("work", "first")
			f.shelve()
			first := git(t, f.repos.clone, "rev-parse", savedRef)
			f.dir = f.prepare("task-1")
			tc.again(t, f)

			f.shelve()

			if got := f.savedBranches(); len(got) != tc.branches {
				t.Errorf("saved branches = %v, want %d", got, tc.branches)
			}
			if !f.reached(first) {
				t.Errorf("no branch reaches the first save, %s", first)
			}
			if tc.want != nil {
				if diff := cmp.Diff(tc.want, f.saved()); diff != "" {
					t.Errorf("saved files (-want +got):\n%s", diff)
				}
			}
		})
	}
}

func TestGitWorkspacesPutsWorkThatMatchesAnEarlierSaveBackOnTheSavedBranch(t *testing.T) {
	cases := []struct {
		name string
		// back returns the resumed folder to what the first save held.
		back func(t *testing.T, f *chatFixture, first string)
	}{
		{name: "by editing the files again", back: func(t *testing.T, f *chatFixture, first string) {
			git(t, f.dir, "reset", "--hard", first+"^")
			f.write("work", "first")
		}},
		{name: "by going back to the first save's commit", back: func(t *testing.T, f *chatFixture, first string) {
			git(t, f.dir, "reset", "--hard", first)
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newChatFixture(t)
			f.write("work", "first")
			f.shelve()
			first := git(t, f.repos.clone, "rev-parse", savedRef)
			f.dir = f.prepare("task-1")
			git(t, f.dir, "reset", "--hard", first+"^")
			f.write("work", "second")
			f.shelve()
			second := git(t, f.repos.clone, "rev-parse", savedRef)
			f.dir = f.prepare("task-1")
			tc.back(t, f, first)

			f.shelve()

			if diff := cmp.Diff(map[string]string{"work": "first"}, f.saved()); diff != "" {
				t.Errorf("saved files (-want +got):\n%s", diff)
			}
			if !f.reached(second) {
				t.Errorf("no branch reaches the second save, %s", second)
			}
		})
	}
}

func TestGitWorkspacesSavesAndRemovesLockedWorktrees(t *testing.T) {
	f := newChatFixture(t)
	nested := filepath.Join(f.dir, "nested")
	git(t, f.dir, "worktree", "add", "--detach", nested)
	writeFile(t, filepath.Join(nested, "inside"), "inside")
	f.write("unpushed.txt", unpushed)
	for _, dir := range []string{nested, f.dir} {
		git(t, f.repos.clone, "worktree", "lock", dir)
	}

	f.shelve()

	if got := f.saved(); got["unpushed.txt"] != unpushed {
		t.Errorf("saved files = %v, want unpushed.txt", got)
	}
	if got := filesOf(t, f.repos.clone, savedRef+"-worktree-nested")["inside"]; got != "inside" {
		t.Errorf("inside on the nested worktree's branch = %q", got)
	}
	dir := f.prepare("task-1")
	if dir != f.dir {
		t.Errorf("the resumed folder = %s, want %s", dir, f.dir)
	}
	if got, err := os.ReadFile(filepath.Join(dir, "unpushed.txt")); err != nil || string(got) != unpushed {
		t.Errorf("unpushed.txt in the resumed folder = %q, %v", got, err)
	}
}

const leftBehindRef = "refs/" + savedRef + "/reflog"

// abandon commits on the detached HEAD of dir and goes back, so that only the
// reflog knows the commit.
func (f *chatFixture) abandon(dir, name string) string {
	f.t.Helper()

	commit := f.commit(dir, name, name)
	git(f.t, dir, "reset", "--hard", "HEAD^")
	return commit
}

func (f *chatFixture) wantReachedBy(branch, commit string) {
	f.t.Helper()

	if printed, err := exec.Command("git", "-C", f.repos.clone, "merge-base", "--is-ancestor", commit, branch).CombinedOutput(); err != nil {
		f.t.Errorf("%s does not reach %s: %v %s", branch, commit, err, printed)
	}
}

func TestGitWorkspacesSavesTheCommitsOnlyTheReflogKnows(t *testing.T) {
	cases := []struct {
		name string
		// leave makes commits no ref reaches and answers them.
		leave func(t *testing.T, f *chatFixture) []string
		want  []string
	}{
		{name: "left by a checkout", want: []string{leftBehindRef}, leave: func(t *testing.T, f *chatFixture) []string {
			commit := f.commit(f.dir, "work", "work")
			git(t, f.dir, "checkout", "--detach", "refs/remotes/origin/main")
			return []string{commit}
		}},
		{name: "amended", want: []string{savedRef, leftBehindRef}, leave: func(t *testing.T, f *chatFixture) []string {
			commit := f.commit(f.dir, "work", "work")
			git(t, f.dir, "commit", "--amend", "-m", "reworded")
			return []string{commit}
		}},
		{name: "reset away", want: []string{leftBehindRef}, leave: func(_ *testing.T, f *chatFixture) []string {
			return []string{f.abandon(f.dir, "work")}
		}},
		{name: "on a branch that was deleted", want: []string{leftBehindRef}, leave: func(t *testing.T, f *chatFixture) []string {
			git(t, f.dir, "checkout", "-b", "feature")
			commit := f.commit(f.dir, "work", "work")
			git(t, f.dir, "checkout", "--detach", "refs/remotes/origin/main")
			git(t, f.dir, "branch", "-D", "feature")
			return []string{commit}
		}},
		{name: "several, one of them on top of another", want: []string{leftBehindRef}, leave: func(t *testing.T, f *chatFixture) []string {
			first := f.commit(f.dir, "one", "one")
			second := f.commit(f.dir, "two", "two")
			git(t, f.dir, "reset", "--hard", "refs/remotes/origin/main")
			return []string{first, second, f.abandon(f.dir, "three"), f.abandon(f.dir, "four")}
		}},
		{name: "before a branch with no commit yet", want: []string{savedRef, leftBehindRef}, leave: func(t *testing.T, f *chatFixture) []string {
			commit := f.abandon(f.dir, "work")
			git(t, f.dir, "checkout", "--orphan", "fresh")
			return []string{commit}
		}},
		{name: "in a worktree whose files are gone", want: []string{leftBehindRef}, leave: func(t *testing.T, f *chatFixture) []string {
			commit := f.abandon(f.dir, "work")
			if err := os.RemoveAll(f.dir); err != nil {
				t.Fatal(err)
			}
			return []string{commit}
		}},
		{name: "in a worktree inside the folder", want: []string{"refs/" + savedRef + "-worktree-nested/reflog"}, leave: func(t *testing.T, f *chatFixture) []string {
			nested := filepath.Join(f.dir, "nested")
			git(t, f.dir, "worktree", "add", "--detach", nested)
			return []string{f.abandon(nested, "work")}
		}},
		{name: "pushed under another id", want: []string{leftBehindRef}, leave: func(t *testing.T, f *chatFixture) []string {
			git(t, f.dir, "checkout", "-b", "feature")
			commit := f.commit(f.dir, "work", "work")
			f.commit(f.repos.pusher, "work", "work")
			git(t, f.repos.pusher, "commit", "--amend", "-m", "made again")
			git(t, f.repos.pusher, "push", "origin", "HEAD:feature")
			git(t, f.dir, "fetch", "origin")
			git(t, f.dir, "reset", "--hard", "refs/remotes/origin/feature")
			return []string{commit}
		}},
		{name: "none, when every commit is on a branch", leave: func(t *testing.T, f *chatFixture) []string {
			git(t, f.dir, "checkout", "-b", "feature")
			f.commit(f.dir, "work", "work")
			git(t, f.dir, "checkout", "--detach", "refs/remotes/origin/main")
			return nil
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newChatFixture(t)
			commits := tc.leave(t, f)

			f.shelve()

			if diff := cmp.Diff(tc.want, f.savedRefs(), cmpopts.EquateEmpty()); diff != "" {
				t.Fatalf("saved refs (-want +got):\n%s", diff)
			}
			if len(commits) == 0 {
				return
			}
			for _, commit := range commits {
				f.wantReachedBy(tc.want[len(tc.want)-1], commit)
			}
		})
	}
}

func TestGitWorkspacesKeepsOneRefOfLeftBehindCommitsAndResumesWithoutIt(t *testing.T) {
	f := newChatFixture(t)
	first := f.abandon(f.dir, "first")
	f.shelve()
	f.dir = f.prepare("task-1")
	if got, want := git(t, f.dir, "rev-parse", "HEAD"), git(t, f.repos.origin, "rev-parse", "refs/heads/main"); got != want {
		t.Errorf("resumed at %s, want the default branch at %s", got, want)
	}
	second := f.abandon(f.dir, "second")
	f.shelve()
	refs := git(t, f.repos.clone, "for-each-ref", "--format=%(refname) %(objectname)")
	f.dir = f.prepare("task-1")

	f.shelve()

	if got := git(t, f.repos.clone, "for-each-ref", "--format=%(refname) %(objectname)"); got != refs {
		t.Errorf("refs after a save with nothing new = %q, want %q", got, refs)
	}
	if diff := cmp.Diff([]string{leftBehindRef}, f.savedRefs()); diff != "" {
		t.Fatalf("saved refs (-want +got):\n%s", diff)
	}
	f.wantReachedBy(leftBehindRef, first)
	f.wantReachedBy(leftBehindRef, second)
}

func TestGitWorkspacesSavesAHeadThatOnlyAnEarlierReflogRefReaches(t *testing.T) {
	f := newChatFixture(t)
	commit := f.abandon(f.dir, "work")
	f.shelve()
	f.dir = f.prepare("task-1")
	git(t, f.dir, "checkout", "--detach", commit)

	f.shelve()

	if diff := cmp.Diff([]string{savedRef, leftBehindRef}, f.savedRefs()); diff != "" {
		t.Fatalf("saved refs (-want +got):\n%s", diff)
	}
	if got := git(t, f.repos.clone, "rev-parse", savedRef); got != commit {
		t.Errorf("saved branch = %s, want %s", got, commit)
	}
}

func TestGitWorkspacesLeavesLeftBehindCommitsOutOfAPush(t *testing.T) {
	for _, push := range [][]string{{"push"}, {"push", "--all"}} {
		t.Run(strings.Join(push, " "), func(t *testing.T) {
			f := newChatFixture(t)
			f.abandon(f.dir, "work")
			f.shelve()
			if diff := cmp.Diff([]string{leftBehindRef}, f.savedRefs()); diff != "" {
				t.Fatalf("saved refs (-want +got):\n%s", diff)
			}
			pushed := f.commit(f.repos.clone, "pushed", "pushed")

			git(t, f.repos.clone, push...)

			if got, want := git(t, f.repos.origin, "for-each-ref", "--format=%(refname) %(objectname)"), "refs/heads/main "+pushed; got != want {
				t.Errorf("refs of the origin = %q, want %q", got, want)
			}
		})
	}
}

func TestGitWorkspacesKeepsAFolderWhoseRemovedSubmoduleHasUnpushedCommits(t *testing.T) {
	removals := []struct {
		name    string
		command []string
	}{
		{name: "removed", command: []string{"rm", "-f", "libs/inner"}},
		{name: "deinitialised", command: []string{"submodule", "deinit", "-f", "libs/inner"}},
	}
	for _, removal := range removals {
		for _, unpushed := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s, unpushed %v", removal.name, unpushed), func(t *testing.T) {
				f := newChatFixture(t)
				git(t, f.dir, "submodule", "add", newInnerRepository(t), "libs/inner")
				if unpushed {
					f.commit(filepath.Join(f.dir, "libs", "inner"), "new", "new")
					git(t, f.dir, "add", "libs/inner")
				}
				git(t, f.dir, "commit", "-m", "add the submodule")
				git(t, f.dir, removal.command...)

				if unpushed {
					f.wantKept("not pushed")
					return
				}
				f.release()
			})
		}
	}
}

func TestGitWorkspacesChecksTheCommitsOfARepositoryStartedAmongTrackedFiles(t *testing.T) {
	for _, committed := range []bool{false, true} {
		t.Run(fmt.Sprintf("committed %v", committed), func(t *testing.T) {
			f := newChatFixture(t)
			f.commit(f.dir, "first.txt", "one more")
			writeFile(t, filepath.Join(f.dir, "lib", "deep", "tracked"), "tracked")
			git(t, f.dir, "add", "lib")
			git(t, f.dir, "commit", "-m", "add lib")
			started := filepath.Join(f.dir, "lib")
			git(t, started, "init")
			writeFile(t, filepath.Join(started, "deep", "changed"), "changed")
			if committed {
				git(t, started, "add", "deep")
				git(t, started, "commit", "-m", "only here")
				f.wantKept("not pushed")
				return
			}

			f.release()

			if got := f.saved()["lib/deep/changed"]; got != "changed" {
				t.Errorf("lib/deep/changed on the saved branch = %q", got)
			}
		})
	}
}

func TestGitWorkspacesChecksARepositoryInPlaceOfATrackedFile(t *testing.T) {
	const name = "first.txt"
	start := func(t *testing.T, f *chatFixture) string {
		dir := filepath.Join(f.dir, name)
		removeAll(t, dir)
		git(t, f.dir, "init", name)
		return dir
	}
	clone := func(t *testing.T, f *chatFixture) string {
		dir := filepath.Join(f.dir, name)
		removeAll(t, dir)
		git(t, f.dir, "clone", newInnerRepository(t), name)
		return dir
	}
	edit := func(t *testing.T, dir, tracked string) {
		writeFile(t, filepath.Join(dir, tracked), "changed")
		writeFile(t, filepath.Join(dir, "u"), "untracked")
	}
	cases := []struct {
		name    string
		replace func(t *testing.T, f *chatFixture)
		// kept is what the error says, or empty when the folder goes.
		kept string
		// want is the mode the saved branch has at the path, or empty for none.
		want string
	}{
		{name: "one started there, with uncommitted work", kept: "uncommitted work", replace: func(t *testing.T, f *chatFixture) {
			dir := start(t, f)
			f.commit(dir, "a", "a")
			edit(t, dir, "a")
		}},
		{name: "a clone with uncommitted work", kept: "uncommitted work", replace: func(t *testing.T, f *chatFixture) {
			edit(t, clone(t, f), "inside.txt")
		}},
		{name: "a clone with nothing of its own", want: "160000", replace: func(t *testing.T, f *chatFixture) { clone(t, f) }},
		{name: "one in place of a link, with an unpushed commit", kept: "not pushed", replace: func(t *testing.T, f *chatFixture) {
			removeAll(t, filepath.Join(f.dir, name))
			if err := os.Symlink("nowhere", filepath.Join(f.dir, name)); err != nil {
				t.Fatal(err)
			}
			git(t, f.dir, "commit", "-am", "make it a link")
			f.commit(start(t, f), "a", "a")
		}},
		{name: "one with no commit and no files", replace: func(t *testing.T, f *chatFixture) { start(t, f) }},
		{name: "one with no commit and a file", kept: "uncommitted work", replace: func(t *testing.T, f *chatFixture) {
			writeFile(t, filepath.Join(start(t, f), "u"), "untracked")
		}},
		{name: "one with uncommitted work in place of a conflicted file", kept: "uncommitted work", replace: func(t *testing.T, f *chatFixture) {
			f.conflict(name)
			edit(t, clone(t, f), "inside.txt")
		}},
		{name: "a clone in place of a conflicted file", want: "160000", replace: func(t *testing.T, f *chatFixture) {
			f.conflict(name)
			clone(t, f)
		}},
		{name: "one with no commit in place of a conflicted file", replace: func(t *testing.T, f *chatFixture) {
			f.conflict(name)
			start(t, f)
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newChatFixture(t)
			tc.replace(t, f)
			f.write("unpushed.txt", unpushed)

			if tc.kept != "" {
				f.wantKept(tc.kept)
				return
			}
			f.release()

			if got := f.saved()["unpushed.txt"]; got != unpushed {
				t.Errorf("saved unpushed.txt = %q, want %q", got, unpushed)
			}
			mode, _, _ := strings.Cut(git(t, f.repos.clone, "ls-tree", savedRef, name), " ")
			if mode != tc.want {
				t.Errorf("mode of %s on the saved branch = %q, want %q", name, mode, tc.want)
			}
		})
	}
}

func TestGitWorkspacesSavesAWorktreeInPlaceOfATrackedFileByItself(t *testing.T) {
	f := newChatFixture(t)
	nested := filepath.Join(f.dir, "first.txt")
	removeAll(t, nested)
	git(t, f.dir, "worktree", "add", "--detach", nested)
	writeFile(t, filepath.Join(nested, "dirty"), "dirty")

	f.release()

	if got := filesOf(t, f.repos.clone, savedRef+"-worktree-first-txt")["dirty"]; got != "dirty" {
		t.Errorf("dirty on the nested worktree's branch = %q", got)
	}
	if got := git(t, f.repos.clone, "ls-tree", savedRef, "first.txt"); got != "" {
		t.Errorf("first.txt on the saved branch = %q, want it deleted", got)
	}
}

func TestGitWorkspacesLeavesARepositoryATrackedPathReachesThroughALinkAlone(t *testing.T) {
	f := newChatFixture(t)
	f.commit(f.dir, filepath.Join("docs", "page"), "page")
	other := t.TempDir()
	git(t, other, "init", "page")
	writeFile(t, filepath.Join(other, "page", "elsewhere"), "elsewhere")
	removeAll(t, filepath.Join(f.dir, "docs"))
	if err := os.Symlink(other, filepath.Join(f.dir, "docs")); err != nil {
		t.Fatal(err)
	}

	f.release()

	if got := f.saved()["docs"]; got != other {
		t.Errorf("docs on the saved branch = %q, want the link to %q", got, other)
	}
}

func TestGitWorkspacesLooksForNoRepositoryBelowAParentThatIsNoLongerAFolder(t *testing.T) {
	replaceByLink := func(t *testing.T, f *chatFixture, target string) {
		removeAll(t, filepath.Join(f.dir, "docs"))
		if err := os.Symlink(target, filepath.Join(f.dir, "docs")); err != nil {
			t.Fatal(err)
		}
	}
	cases := []struct {
		name    string
		replace func(t *testing.T, f *chatFixture)
	}{
		{name: "a file", replace: func(t *testing.T, f *chatFixture) {
			removeAll(t, filepath.Join(f.dir, "docs"))
			f.write("docs", "x")
		}},
		{name: "a link to another repository", replace: func(t *testing.T, f *chatFixture) {
			other := newInnerRepository(t)
			f.commit(other, "only-here", "only here")
			replaceByLink(t, f, other)
		}},
		{name: "a link to a folder with a repository below", replace: func(t *testing.T, f *chatFixture) {
			other := t.TempDir()
			deep := filepath.Join(other, "deep")
			if err := os.Mkdir(deep, 0o700); err != nil {
				t.Fatal(err)
			}
			git(t, deep, "init")
			f.commit(deep, "only-here", "only here")
			replaceByLink(t, f, other)
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newChatFixture(t)
			f.commit(f.dir, filepath.Join("docs", "readme"), "readme")
			f.commit(f.dir, filepath.Join("docs", "deep", "page"), "page")
			tc.replace(t, f)
			f.write("unpushed.txt", unpushed)

			f.release()

			if got := f.saved()["unpushed.txt"]; got != unpushed {
				t.Errorf("saved unpushed.txt = %q, want %q", got, unpushed)
			}
		})
	}
}

func TestGitWorkspacesKeepsAFolderWhenItCannotTellWhetherAParentIsAFolder(t *testing.T) {
	f := newChatFixture(t)
	blob := git(t, f.dir, "rev-parse", "HEAD:first.txt")
	git(t, f.dir, "update-index", "--add", "--cacheinfo", "100644,"+blob+","+strings.Repeat("n", 300)+"/file")

	f.wantKept("file name too long")
}

func TestGitWorkspacesRepeatingASaveThatFailedAddsNothing(t *testing.T) {
	f := newChatFixture(t)
	nested := filepath.Join(f.dir, "nested")
	git(t, f.dir, "worktree", "add", "--detach", nested)
	f.abandon(nested, "amended")
	writeFile(t, filepath.Join(nested, "work"), "work")
	f.write("first.txt", "staged")
	git(t, f.dir, "add", "first.txt")
	f.write("first.txt", "in the file")
	git(t, f.repos.clone, "checkout", "-b", savedRef)
	index := git(t, f.dir, "rev-parse", "--path-format=absolute", "--git-path", "index")
	before, err := os.ReadFile(index)
	if err != nil {
		t.Fatal(err)
	}

	f.wantKept("checked out outside")
	refs := git(t, f.repos.clone, "for-each-ref", "--format=%(refname) %(objectname)")
	time.Sleep(time.Until(time.Now().Truncate(time.Second).Add(time.Second)))
	f.wantKept("checked out outside")

	if got := git(t, f.repos.clone, "for-each-ref", "--format=%(refname) %(objectname)"); got != refs {
		t.Errorf("refs after the second try = %q, want %q", got, refs)
	}
	if after, err := os.ReadFile(index); err != nil || !bytes.Equal(before, after) {
		t.Errorf("the worktree's index changed: %v", err)
	}
}

func TestGitWorkspacesSavesOnlyTheHeadOfAWorktreeWhoseFilesAreGone(t *testing.T) {
	f := newChatFixture(t)
	commit := f.commit(f.dir, "work", "work")
	if err := os.RemoveAll(f.dir); err != nil {
		t.Fatal(err)
	}

	f.shelve()

	if got := git(t, f.repos.clone, "rev-parse", savedRef); got != commit {
		t.Errorf("saved branch = %s, want the worktree's HEAD %s", got, commit)
	}
	if got := f.prepare("task-1"); git(t, got, "rev-parse", "HEAD") != commit {
		t.Errorf("the folder made again is not at %s", commit)
	}
}

// gitDirOf is the git folder the clone keeps of the worktree at dir.
func gitDirOf(t *testing.T, dir string) string {
	t.Helper()
	return git(t, dir, "rev-parse", "--path-format=absolute", "--git-dir")
}

// recordRelativePath writes where the worktree at dir is as git does with
// worktree.useRelativePaths, which not every git the tests run on knows.
func recordRelativePath(t *testing.T, dir string) {
	t.Helper()

	gitDir := gitDirOf(t, dir)
	top := git(t, dir, "rev-parse", "--path-format=absolute", "--show-toplevel")
	relative, err := filepath.Rel(gitDir, filepath.Join(top, ".git"))
	if err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(gitDir, "gitdir"), relative+"\n")
}

func removeAll(t *testing.T, dir string) {
	t.Helper()

	if err := os.RemoveAll(dir); err != nil {
		t.Fatal(err)
	}
}

func TestGitWorkspacesSavesAGoneWorktreeRecordedByARelativePath(t *testing.T) {
	cases := []struct {
		name string
		// lose makes a commit only a reflog knows, takes the files away and
		// answers the commit.
		lose func(t *testing.T, f *chatFixture) string
		want string
	}{
		{name: "a worktree inside the folder", want: "refs/" + savedRef + "-worktree-nested/reflog", lose: func(t *testing.T, f *chatFixture) string {
			nested := filepath.Join(f.dir, "nested")
			git(t, f.dir, "worktree", "add", "--detach", nested)
			commit := f.abandon(nested, "work")
			recordRelativePath(t, nested)
			removeAll(t, nested)
			return commit
		}},
		{name: "the emptied task folder", want: leftBehindRef, lose: func(t *testing.T, f *chatFixture) string {
			commit := f.abandon(f.dir, "work")
			recordRelativePath(t, f.dir)
			removeAll(t, f.dir)
			if err := os.Mkdir(f.dir, 0o700); err != nil {
				t.Fatal(err)
			}
			return commit
		}},
		{name: "the missing task folder", want: leftBehindRef, lose: func(t *testing.T, f *chatFixture) string {
			commit := f.abandon(f.dir, "work")
			recordRelativePath(t, f.dir)
			removeAll(t, f.dir)
			return commit
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newChatFixture(t)
			commit := tc.lose(t, f)

			f.release()

			if diff := cmp.Diff([]string{tc.want}, f.savedRefs()); diff != "" {
				t.Fatalf("saved refs (-want +got):\n%s", diff)
			}
			f.wantReachedBy(tc.want, commit)
		})
	}
}

// wantUnsaved releases a chat whose folder is gone, and wants an error saying
// why, with the chat and the git folder of its worktree kept.
func (f *chatFixture) wantUnsaved(why, gitDir string) {
	f.t.Helper()

	err := f.workspaces.Release(f.t.Context(), "task-1")

	if err == nil || !strings.Contains(err.Error(), why) {
		f.t.Errorf("Release() = %v, want an error saying %q", err, why)
	}
	if entries := ledgerEntries(f.t, f.repos.root); len(entries) != 1 || entries[0].Disposable {
		f.t.Errorf("ledger = %+v, want the entry kept, not disposable", entries)
	}
	if _, err := os.Stat(gitDir); err != nil {
		f.t.Errorf("Stat(%s) = %v, want the worktree's git folder kept", gitDir, err)
	}
}

func TestGitWorkspacesKeepsAGoneWorktreeWhoseSubmoduleHasUnpushedCommits(t *testing.T) {
	f := newChatFixture(t)
	git(t, f.dir, "submodule", "add", newInnerRepository(t), "inner")
	f.commit(filepath.Join(f.dir, "inner"), "new", "new")
	gitDir := gitDirOf(t, f.dir)
	recordRelativePath(t, f.dir)
	removeAll(t, f.dir)

	f.wantUnsaved("not pushed", gitDir)
}

func TestGitWorkspacesKeepsWhatItCannotTellIsSaved(t *testing.T) {
	cases := []struct {
		name  string
		why   string
		spoil func(t *testing.T, gitDir string)
	}{
		{name: "a git folder with no record of its worktree", why: "does not say where its worktree is", spoil: func(t *testing.T, gitDir string) {
			removeAll(t, filepath.Join(gitDir, "gitdir"))
		}},
		{name: "a git folder with an empty record of its worktree", why: "does not say where its worktree is", spoil: func(t *testing.T, gitDir string) {
			writeFile(t, filepath.Join(gitDir, "gitdir"), "")
		}},
		{name: "a submodule repository with no HEAD", why: "is damaged", spoil: func(t *testing.T, gitDir string) {
			removeAll(t, filepath.Join(gitDir, "modules", "inner", "HEAD"))
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newChatFixture(t)
			git(t, f.dir, "submodule", "add", newInnerRepository(t), "inner")
			f.commit(f.dir, "work", "work")
			gitDir := gitDirOf(t, f.dir)
			removeAll(t, f.dir)
			tc.spoil(t, gitDir)

			f.wantUnsaved(tc.why, gitDir)
		})
	}
}

// changedListing is a git whose worktree list is passed through change.
type changedListing struct {
	tasks.GitRunner
	change func(listed string) string
}

func (c changedListing) Stream(ctx context.Context, env []string, stdout io.Writer, program string, args ...string) ([]byte, error) {
	if !slices.Contains(args, "worktree") || !slices.Contains(args, "list") {
		return c.GitRunner.Stream(ctx, env, stdout, program, args...)
	}
	var listed bytes.Buffer
	stderr, err := c.GitRunner.Stream(ctx, env, &listed, program, args...)
	_, writeErr := io.WriteString(stdout, c.change(listed.String()))
	return stderr, errors.Join(err, writeErr)
}

func TestGitWorkspacesFailsWhenTheWorktreeListAndTheGitFoldersDisagree(t *testing.T) {
	cases := []struct {
		name   string
		why    string
		change func(t *testing.T, f *chatFixture, gitDir, listed string) string
	}{
		{name: "a listed worktree with no git folder", why: "its git folder cannot be found", change: func(t *testing.T, _ *chatFixture, gitDir, listed string) string {
			if err := os.Rename(gitDir, filepath.Join(t.TempDir(), "moved")); err != nil {
				t.Error(err)
			}
			return listed
		}},
		{name: "a git folder of a worktree that is not listed", why: "git does not list the worktree", change: func(_ *testing.T, f *chatFixture, _, listed string) string {
			return strings.ReplaceAll(listed, filepath.Base(f.dir), "other")
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newChatFixture(t)
			f.abandon(f.dir, "work")
			gitDir := gitDirOf(t, f.dir)
			removeAll(t, f.dir)
			f.workspaces.Git = changedListing{GitRunner: f.workspaces.Git, change: func(listed string) string {
				return tc.change(t, f, gitDir, listed)
			}}

			err := f.workspaces.Release(t.Context(), "task-1")

			if err == nil || !strings.Contains(err.Error(), tc.why) {
				t.Errorf("Release() = %v, want an error saying %q", err, tc.why)
			}
			if entries := ledgerEntries(t, f.repos.root); len(entries) != 1 || entries[0].Disposable {
				t.Errorf("ledger = %+v, want the entry kept, not disposable", entries)
			}
		})
	}
}

func TestGitWorkspacesSavesATaskBesideTheDamagedRecordOfAnotherWorktree(t *testing.T) {
	damages := []struct {
		name   string
		damage func(t *testing.T, record string)
	}{
		{name: "missing", damage: func(t *testing.T, record string) { removeAll(t, record) }},
		{name: "empty", damage: func(t *testing.T, record string) { writeFile(t, record, "") }},
		{name: "garbled", damage: func(t *testing.T, record string) { writeFile(t, record, "\x01\x02 no path") }},
	}
	for _, tc := range damages {
		for _, gone := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s, folder gone %v", tc.name, gone), func(t *testing.T) {
				f := newChatFixture(t)
				other := filepath.Join(t.TempDir(), "other")
				git(t, f.repos.clone, "worktree", "add", "--detach", other)
				tc.damage(t, filepath.Join(gitDirOf(t, other), "gitdir"))
				commit := f.commit(f.dir, "work", "work")
				if gone {
					removeAll(t, f.dir)
				}

				f.release()

				if got := git(t, f.repos.clone, "rev-parse", savedRef); got != commit {
					t.Errorf("saved branch = %s, want %s", got, commit)
				}
				f.dir = f.prepare("task-1")
				f.release()
			})
		}
	}
}

func TestGitWorkspacesReleasesAChatWithNeitherFolderNorWorktree(t *testing.T) {
	f := newChatFixture(t)
	removeAll(t, f.dir)
	git(t, f.repos.clone, "worktree", "prune")

	f.release()

	if entries := ledgerEntries(t, f.repos.root); len(entries) != 0 {
		t.Errorf("ledger = %v, want it empty", entries)
	}
	if got := f.savedBranches(); len(got) != 0 {
		t.Errorf("saved branches = %v, want none", got)
	}
}

func TestGitWorkspacesKeepsAFolderItCannotReadAsItsWorktree(t *testing.T) {
	cases := []struct {
		name    string
		why     string
		replace func(t *testing.T, f *chatFixture)
	}{
		{name: "replaced by a link", why: "no longer a folder", replace: func(t *testing.T, f *chatFixture) {
			if err := os.RemoveAll(f.dir); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(f.repos.clone, f.dir); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "with another repository in place of .git", why: "no longer the worktree", replace: func(t *testing.T, f *chatFixture) {
			if err := os.Remove(filepath.Join(f.dir, ".git")); err != nil {
				t.Fatal(err)
			}
			git(t, f.dir, "init")
		}},
		{name: "with its clone gone", why: "is gone", replace: func(t *testing.T, f *chatFixture) {
			if err := os.Rename(f.repos.clone, f.repos.clone+"-moved"); err != nil {
				t.Fatal(err)
			}
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newChatFixture(t)
			f.write("unpushed.txt", unpushed)
			tc.replace(t, f)

			f.wantKept(tc.why)
		})
	}
}

func TestGitWorkspacesDropsAChatWhoseCloneAndFolderAreBothGone(t *testing.T) {
	f := newChatFixture(t)
	for _, dir := range []string{f.dir, f.repos.clone} {
		if err := os.RemoveAll(dir); err != nil {
			t.Fatal(err)
		}
	}

	f.shelve()

	if entries := ledgerEntries(t, f.repos.root); len(entries) != 0 {
		t.Errorf("ledger = %v, want it empty", entries)
	}
}

func TestGitWorkspacesNeverSavesOrResumesInAHalfMadeFolder(t *testing.T) {
	f := newChatFixture(t)
	ledger := &tasks.Ledger{Path: filepath.Join(f.repos.root, "ledger.json")}
	if err := ledger.SetDisposable("task-1", true); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(f.dir, "first.txt")); err != nil {
		t.Fatal(err)
	}
	git(t, f.repos.clone, "worktree", "lock", "--reason", "initializing", f.dir)

	dir := f.prepare("task-1")

	if _, err := os.Stat(filepath.Join(dir, "first.txt")); err != nil {
		t.Errorf("the folder was not made again: %v", err)
	}
	if got := f.savedBranches(); len(got) != 0 {
		t.Errorf("saved branches = %v, want none", got)
	}
}

func TestGitWorkspacesSavesThroughARootBehindALink(t *testing.T) {
	r := newRepos(t)
	r.record("session-1", "owner/repo", r.clone)
	link := filepath.Join(t.TempDir(), "link")
	if err := os.MkdirAll(r.root, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(r.root, link); err != nil {
		t.Fatal(err)
	}
	r.root = link
	f := &chatFixture{t: t, repos: r, workspaces: r.workspaces(gitHubURL)}
	f.dir = f.prepare("task-1")
	f.write("unpushed.txt", unpushed)

	f.release()

	if got := f.saved()["unpushed.txt"]; got != unpushed {
		t.Errorf("saved unpushed.txt = %q, want %q", got, unpushed)
	}
}

func TestGitWorkspacesSavesTwoTasksOfOneCloneAtOnce(t *testing.T) {
	f := newChatFixture(t)
	ids := []string{"task-1", "task-2"}
	writeFile(t, filepath.Join(f.dir, "work"), ids[0])
	writeFile(t, filepath.Join(f.prepare(ids[1]), "work"), ids[1])

	errs := make([]error, len(ids))
	var wg sync.WaitGroup
	for i, id := range ids {
		wg.Go(func() { errs[i] = f.workspaces.Release(t.Context(), id) })
	}
	wg.Wait()

	if err := errors.Join(errs...); err != nil {
		t.Fatalf("Release() failed: %v", err)
	}
	for _, id := range ids {
		if got := filesOf(t, f.repos.clone, "dash-task/"+id)["work"]; got != id {
			t.Errorf("work of %s = %q", id, got)
		}
	}
	if got := f.savedBranches(); !slices.Equal(got, []string{"dash-task/task-1", "dash-task/task-2"}) {
		t.Errorf("saved branches = %v", got)
	}
}
