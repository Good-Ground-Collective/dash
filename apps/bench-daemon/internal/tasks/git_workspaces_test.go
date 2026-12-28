package tasks_test

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const gitHubURL = "https://github.com/owner/repo.git"

// repos is a bare origin, a clone of it that a mission works in, and a second
// working copy used to push to the origin.
type repos struct {
	t       *testing.T
	origin  string
	pusher  string
	clone   string
	records string
	root    string
}

// gitSetup keeps git away from the real user's configuration.
func gitSetup(t *testing.T) {
	t.Helper()

	home := t.TempDir()
	config := filepath.Join(home, "gitconfig")
	content := "[user]\n\tname = Test\n\temail = test@example.com\n[init]\n\tdefaultBranch = main\n[protocol \"file\"]\n\tallow = always\n"
	if err := os.WriteFile(config, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, "xdg"))
	t.Setenv("GIT_CONFIG_GLOBAL", config)
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
}

func realPath(t *testing.T, path string) string {
	t.Helper()

	resolved, err := filepath.EvalSymlinks(path)
	if err != nil {
		t.Fatalf("resolve %s: %v", path, err)
	}
	return resolved
}

func git(t *testing.T, dir string, args ...string) string {
	t.Helper()

	command := exec.Command("git", append([]string{"-C", dir}, args...)...)
	printed, err := command.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v in %s: %v\n%s", args, dir, err, printed)
	}
	return strings.TrimSpace(string(printed))
}

func newRepos(t *testing.T) *repos {
	t.Helper()
	gitSetup(t)

	base := realPath(t, t.TempDir())
	r := &repos{
		t:       t,
		origin:  filepath.Join(base, "origin.git"),
		pusher:  filepath.Join(base, "pusher"),
		clone:   filepath.Join(base, "clone"),
		records: filepath.Join(base, "records"),
		root:    filepath.Join(base, "state", "tasks"),
	}
	for _, dir := range []string{r.origin, r.pusher, r.records} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	git(t, r.origin, "init", "--bare")
	git(t, r.pusher, "init")
	git(t, r.pusher, "remote", "add", "origin", r.origin)
	r.push("first.txt", "one")
	git(t, base, "clone", r.origin, r.clone)
	return r
}

func (r *repos) push(name, content string) {
	r.t.Helper()

	if err := os.WriteFile(filepath.Join(r.pusher, name), []byte(content), 0o600); err != nil {
		r.t.Fatal(err)
	}
	git(r.t, r.pusher, "add", name)
	git(r.t, r.pusher, "commit", "-m", "add "+name)
	git(r.t, r.pusher, "push", "origin", "HEAD:main")
}

func (r *repos) record(sessionID, repository, cwd string) {
	r.t.Helper()

	content, err := json.Marshal(map[string]string{
		"sessionId":  sessionID,
		"harness":    "claude-code",
		"kind":       "epic",
		"id":         "1032",
		"cwd":        cwd,
		"repository": repository,
	})
	if err != nil {
		r.t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(r.records, sessionID+".json"), content, 0o600); err != nil {
		r.t.Fatal(err)
	}
}

func (r *repos) worktrees() []string {
	r.t.Helper()

	var listed []string
	for line := range strings.SplitSeq(git(r.t, r.clone, "worktree", "list", "--porcelain"), "\n") {
		if path, ok := strings.CutPrefix(line, "worktree "); ok {
			listed = append(listed, path)
		}
	}
	return listed
}

// remoteAt answers the remote URL for every clone, as git cannot be made to
// print a github.com URL for a clone it can reach on disk.
type remoteAt struct {
	harness.ExecRunner

	url string
}

func (r remoteAt) Capture(ctx context.Context, env []string, program string, args ...string) ([]byte, []byte, error) {
	if slices.Contains(args, "get-url") {
		return []byte(r.url + "\n"), nil, nil
	}
	return r.ExecRunner.Capture(ctx, env, program, args...)
}

func (r *repos) workspaces(remote string) *tasks.GitWorkspaces {
	return tasks.NewGitWorkspaces(r.root, r.records, remoteAt{ExecRunner: harness.ExecRunner{Path: os.Getenv("PATH")}, url: remote})
}

func assignment(taskID string, repository *string) standards.TaskAssignedV1 {
	return standards.TaskAssignedV1{Payload: standards.TaskAssignedV1Payload{TaskID: taskID, Repository: repository}}
}

func ptr(value string) *string { return &value }

func TestGitWorkspacesCutsADetachedWorktreeFromTheFetchedDefaultBranch(t *testing.T) {
	r := newRepos(t)
	r.record("session-1", "owner/repo", r.clone)
	r.push("second.txt", "two")
	workspaces := r.workspaces(gitHubURL)

	dir, err := workspaces.Prepare(t.Context(), assignment("task-1", ptr("owner/repo")))
	if err != nil {
		t.Fatalf("Prepare() failed: %v", err)
	}

	if want := filepath.Join(r.root, "task-1"); dir != want {
		t.Errorf("Prepare() = %q, want %q", dir, want)
	}
	if _, err := os.Stat(filepath.Join(dir, "second.txt")); err != nil {
		t.Errorf("worktree lacks second.txt pushed after the clone was made: %v", err)
	}
	if got, want := git(t, dir, "rev-parse", "HEAD"), git(t, r.origin, "rev-parse", "refs/heads/main"); got != want {
		t.Errorf("worktree HEAD = %s, want origin/main %s", got, want)
	}
	if branch := git(t, dir, "branch", "--show-current"); branch != "" {
		t.Errorf("worktree is on branch %q, want a detached HEAD", branch)
	}
	if got := r.worktrees(); !slices.Contains(got, dir) {
		t.Errorf("worktree list = %v, want it to include %s", got, dir)
	}
}

func TestGitWorkspacesReleaseRemovesTheWorktreeAndItsLedgerEntry(t *testing.T) {
	r := newRepos(t)
	r.record("session-1", "owner/repo", r.clone)
	workspaces := r.workspaces(gitHubURL)
	dir, err := workspaces.Prepare(t.Context(), assignment("task-1", ptr("owner/repo")))
	if err != nil {
		t.Fatalf("Prepare() failed: %v", err)
	}

	if err := workspaces.Release(t.Context(), "task-1"); err != nil {
		t.Fatalf("Release() failed: %v", err)
	}

	if _, err := os.Stat(dir); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("Stat(%s) = %v, want the folder gone", dir, err)
	}
	if diff := cmp.Diff([]string{r.clone}, r.worktrees()); diff != "" {
		t.Errorf("worktree list (-want +got):\n%s", diff)
	}
	if entries := ledgerEntries(t, r.root); len(entries) != 0 {
		t.Errorf("ledger = %v, want it empty", entries)
	}
}

func ledgerEntries(t *testing.T, root string) []tasks.LedgerEntry {
	t.Helper()

	entries, err := (&tasks.Ledger{Path: filepath.Join(root, "ledger.json")}).Entries()
	if err != nil {
		t.Fatalf("read the ledger: %v", err)
	}
	return entries
}

func TestGitWorkspacesMakesAnEmptyScratchFolderForATaskWithoutARepository(t *testing.T) {
	r := newRepos(t)
	workspaces := r.workspaces(gitHubURL)

	dir, err := workspaces.Prepare(t.Context(), assignment("task-1", nil))
	if err != nil {
		t.Fatalf("Prepare() failed: %v", err)
	}

	entries, err := os.ReadDir(dir)
	if err != nil || len(entries) != 0 {
		t.Errorf("ReadDir(%s) = %v, %v, want an empty folder", dir, entries, err)
	}
	if want := filepath.Join(r.root, "task-1"); dir != want {
		t.Errorf("Prepare() = %q, want %q", dir, want)
	}

	if err := workspaces.Release(t.Context(), "task-1"); err != nil {
		t.Fatalf("Release() failed: %v", err)
	}
	if _, err := os.Stat(dir); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("Stat(%s) = %v, want the folder gone", dir, err)
	}
	if entries := ledgerEntries(t, r.root); len(entries) != 0 {
		t.Errorf("ledger = %v, want it empty", entries)
	}
}

func TestGitWorkspacesWithoutACloneAnswersErrNoCloneAndLeavesNothing(t *testing.T) {
	cases := []struct {
		name   string
		record func(r *repos)
		remote string
	}{
		{name: "no mission record", record: func(*repos) {}, remote: gitHubURL},
		{name: "a record whose clone has another origin", record: func(r *repos) { r.record("session-1", "owner/repo", r.clone) }, remote: "https://github.com/owner/other.git"},
		{name: "a record whose folder is gone", record: func(r *repos) { r.record("session-1", "owner/repo", filepath.Join(r.root, "missing")) }, remote: gitHubURL},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := newRepos(t)
			tc.record(r)

			_, err := r.workspaces(tc.remote).Prepare(t.Context(), assignment("task-1", ptr("owner/repo")))

			if !errors.Is(err, tasks.ErrNoClone) {
				t.Errorf("Prepare() error = %v, want ErrNoClone", err)
			}
			if entries := ledgerEntries(t, r.root); len(entries) != 0 {
				t.Errorf("ledger = %v, want it empty", entries)
			}
		})
	}
}

func TestGitWorkspacesFindsTheCloneOfAMissionRecordedUnderItsTrackerRepository(t *testing.T) {
	r := newRepos(t)
	r.record("session-1", "other/tracker", r.clone)

	dir, err := r.workspaces("https://github.com/owner/code.git").Prepare(t.Context(), assignment("task-1", ptr("owner/code")))
	if err != nil {
		t.Fatalf("Prepare() failed: %v", err)
	}

	if got := r.worktrees(); !slices.Contains(got, dir) {
		t.Errorf("worktree list = %v, want it to include %s", got, dir)
	}
}

func TestGitWorkspacesFindsTheDefaultBranchWhenTheCloneNeverRecordedOne(t *testing.T) {
	r := newRepos(t)
	r.record("session-1", "owner/repo", r.clone)
	git(t, r.clone, "remote", "set-head", "origin", "-d")

	dir, err := r.workspaces(gitHubURL).Prepare(t.Context(), assignment("task-1", ptr("owner/repo")))
	if err != nil {
		t.Fatalf("Prepare() failed: %v", err)
	}

	if _, err := os.Stat(filepath.Join(dir, "first.txt")); err != nil {
		t.Errorf("worktree lacks first.txt: %v", err)
	}
}

func TestGitWorkspacesReleaseAllRemovesWhatAnEarlierRunLeft(t *testing.T) {
	r := newRepos(t)
	r.record("session-1", "owner/repo", r.clone)
	earlier := r.workspaces(gitHubURL)
	worktree, err := earlier.Prepare(t.Context(), assignment("task-1", ptr("owner/repo")))
	if err != nil {
		t.Fatalf("Prepare() failed: %v", err)
	}
	scratch, err := earlier.Prepare(t.Context(), assignment("task-2", nil))
	if err != nil {
		t.Fatalf("Prepare() failed: %v", err)
	}

	if err := r.workspaces(gitHubURL).ReleaseAll(t.Context(), time.Now()); err != nil {
		t.Fatalf("ReleaseAll() failed: %v", err)
	}

	for _, dir := range []string{worktree, scratch} {
		if _, err := os.Stat(dir); !errors.Is(err, os.ErrNotExist) {
			t.Errorf("Stat(%s) = %v, want the folder gone", dir, err)
		}
	}
	if diff := cmp.Diff([]string{r.clone}, r.worktrees()); diff != "" {
		t.Errorf("worktree list (-want +got):\n%s", diff)
	}
	if entries := ledgerEntries(t, r.root); len(entries) != 0 {
		t.Errorf("ledger = %v, want it empty", entries)
	}
}

func TestGitWorkspacesReleaseAllRemovesAFolderWhoseCloneIsGone(t *testing.T) {
	r := newRepos(t)
	r.record("session-1", "owner/repo", r.clone)
	workspaces := r.workspaces(gitHubURL)
	dir, err := workspaces.Prepare(t.Context(), assignment("task-1", ptr("owner/repo")))
	if err != nil {
		t.Fatalf("Prepare() failed: %v", err)
	}
	if err := os.RemoveAll(r.clone); err != nil {
		t.Fatal(err)
	}

	if err := workspaces.ReleaseAll(t.Context(), time.Now()); err != nil {
		t.Fatalf("ReleaseAll() failed: %v", err)
	}

	if _, err := os.Stat(dir); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("Stat(%s) = %v, want the folder gone", dir, err)
	}
	if entries := ledgerEntries(t, r.root); len(entries) != 0 {
		t.Errorf("ledger = %v, want it empty", entries)
	}
}

func TestGitWorkspacesLeavesAFolderOutsideItsRootAlone(t *testing.T) {
	r := newRepos(t)
	outside := t.TempDir()
	ledger := &tasks.Ledger{Path: filepath.Join(r.root, "ledger.json")}
	if err := ledger.Add(tasks.LedgerEntry{TaskID: "task-1", Dir: outside}); err != nil {
		t.Fatal(err)
	}

	err := r.workspaces(gitHubURL).ReleaseAll(t.Context(), time.Now())

	if err == nil {
		t.Error("ReleaseAll() = nil, want an error naming the entry")
	}
	if _, statErr := os.Stat(outside); statErr != nil {
		t.Errorf("Stat(%s) = %v, want the folder left in place", outside, statErr)
	}
	if entries := ledgerEntries(t, r.root); len(entries) != 0 {
		t.Errorf("ledger = %v, want the entry dropped", entries)
	}
}

func TestGitWorkspacesRefusesATaskIDThatCannotNameAFolder(t *testing.T) {
	for _, taskID := range []string{"", "..", "../escape", "a/b", "ledger.json", "-flag"} {
		t.Run(taskID, func(t *testing.T) {
			r := newRepos(t)

			dir, err := r.workspaces(gitHubURL).Prepare(t.Context(), assignment(taskID, nil))

			if err == nil {
				t.Errorf("Prepare(%q) = %q, want an error", taskID, dir)
			}
		})
	}
}

func TestGitWorkspacesCreatesTheTaskRootPrivateBeforeTheFirstLedgerWrite(t *testing.T) {
	cases := []struct {
		name       string
		repository *string
	}{
		{name: "scratch task"},
		{name: "repository task", repository: ptr("owner/repo")},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := newRepos(t)
			r.record("session-1", "owner/repo", r.clone)
			if _, err := os.Stat(r.root); !errors.Is(err, os.ErrNotExist) {
				t.Fatalf("Stat(%s) = %v, want a root that does not exist yet", r.root, err)
			}

			if _, err := r.workspaces(gitHubURL).Prepare(t.Context(), assignment("task-1", tc.repository)); err != nil {
				t.Fatalf("Prepare() failed: %v", err)
			}

			info, err := os.Stat(r.root)
			if err != nil {
				t.Fatalf("Stat(%s) failed: %v", r.root, err)
			}
			if got, want := info.Mode().Perm(), os.FileMode(0o700); got != want {
				t.Errorf("task root mode = %v, want %v", got, want)
			}
		})
	}
}
