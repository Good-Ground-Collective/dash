package tasks_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

func (r *repos) worktreeListing() string {
	r.t.Helper()

	return git(r.t, r.clone, "worktree", "list", "--porcelain")
}

func TestGitWorkspacesReleaseCleansTheMainCloneWhenTheMissionsWorktreeIsGone(t *testing.T) {
	cases := []struct {
		name    string
		release func(t *testing.T, w *tasks.GitWorkspaces)
	}{
		{name: "Release", release: func(t *testing.T, w *tasks.GitWorkspaces) {
			t.Helper()
			if err := w.Release(t.Context(), "task-1"); err != nil {
				t.Fatalf("Release() failed: %v", err)
			}
		}},
		{name: "ReleaseAll", release: func(t *testing.T, w *tasks.GitWorkspaces) {
			t.Helper()
			if err := w.ReleaseAll(t.Context(), time.Now()); err != nil {
				t.Fatalf("ReleaseAll() failed: %v", err)
			}
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := newRepos(t)
			mission := filepath.Join(filepath.Dir(r.clone), "mission")
			git(t, r.clone, "worktree", "add", "--detach", mission)
			r.record("session-1", "owner/repo", mission)
			workspaces := r.workspaces(gitHubURL)
			dir, err := workspaces.Prepare(t.Context(), assignment("task-1", ptr("owner/repo")))
			if err != nil {
				t.Fatalf("Prepare() failed: %v", err)
			}
			if got := ledgerEntries(t, r.root); len(got) != 1 || got[0].Clone != r.clone {
				t.Fatalf("ledger = %+v, want one entry for the clone %s", got, r.clone)
			}
			git(t, r.clone, "worktree", "remove", "--force", mission)

			tc.release(t, workspaces)

			if _, err := os.Stat(dir); !errors.Is(err, os.ErrNotExist) {
				t.Errorf("Stat(%s) = %v, want the folder gone", dir, err)
			}
			if entries := ledgerEntries(t, r.root); len(entries) != 0 {
				t.Errorf("ledger = %v, want it empty", entries)
			}
			listing := r.worktreeListing()
			if strings.Contains(listing, dir) || strings.Contains(listing, "prunable") {
				t.Errorf("worktree list = %q, want no task folder and no prunable entry", listing)
			}
		})
	}
}

const fetchHold = 200 * time.Millisecond

// observedGit counts the fetches in flight in each clone. A fetch of a local
// repository is over in milliseconds, so fetchHold keeps each one in flight
// long enough that two not serialised by the clone's lock always overlap.
type observedGit struct {
	harness.ExecRunner

	fetchHold time.Duration
	mu        sync.Mutex
	envs      [][]string
	active    map[string]int
	overlaps  []string
	stderr    string
	failFetch bool
}

func (o *observedGit) Capture(ctx context.Context, env []string, program string, args ...string) ([]byte, []byte, error) {
	o.mu.Lock()
	o.envs = append(o.envs, slices.Clone(env))
	o.mu.Unlock()

	command := ""
	if i := slices.Index(args, "-C"); i >= 0 && i+2 < len(args) {
		command = args[i+2]
	}
	if slices.Contains(args, "get-url") {
		return []byte(gitHubURL + "\n"), nil, nil
	}
	if command != "fetch" {
		return o.ExecRunner.Capture(ctx, env, program, args...)
	}

	clone := args[slices.Index(args, "-C")+1]
	o.mu.Lock()
	if o.active == nil {
		o.active = map[string]int{}
	}
	o.active[clone]++
	if o.active[clone] > 1 {
		o.overlaps = append(o.overlaps, clone)
	}
	o.mu.Unlock()
	defer func() {
		o.mu.Lock()
		o.active[clone]--
		o.mu.Unlock()
	}()
	if !sleepFor(ctx, o.fetchHold) {
		return nil, nil, ctx.Err()
	}

	if o.failFetch {
		return nil, []byte("fatal: could not read Username for 'https://github.com': terminal prompts disabled\n"), errors.New("exit status 128")
	}
	return o.ExecRunner.Capture(ctx, env, program, args...)
}

func TestGitWorkspacesNeverFetchesTheSameCloneTwiceAtOnce(t *testing.T) {
	r := newRepos(t)
	r.record("session-1", "owner/repo", r.clone)
	observed := &observedGit{ExecRunner: harness.ExecRunner{Path: os.Getenv("PATH")}, fetchHold: fetchHold}
	workspaces := tasks.NewGitWorkspaces(r.root, r.records, observed)

	ids := []string{"task-1", "task-2", "task-3", "task-4"}
	errs := make([]error, len(ids))
	dirs := make([]string, len(ids))
	var wg sync.WaitGroup
	for i, id := range ids {
		wg.Go(func() {
			dirs[i], errs[i] = workspaces.Prepare(t.Context(), assignment(id, ptr("owner/repo")))
		})
	}
	wg.Wait()

	for i, err := range errs {
		if err != nil {
			t.Errorf("Prepare(%s) failed: %v", ids[i], err)
		}
	}
	if diff := cmp.Diff([]string(nil), observed.overlaps); diff != "" {
		t.Errorf("fetches overlapped in clones (-want +got):\n%s", diff)
	}
	listing := r.worktreeListing()
	for _, dir := range dirs {
		if !strings.Contains(listing, dir) {
			t.Errorf("worktree list = %q, want it to include %s", listing, dir)
		}
	}
}

func TestGitWorkspacesRunsEveryGitWithoutPrompts(t *testing.T) {
	r := newRepos(t)
	r.record("session-1", "owner/repo", r.clone)
	observed := &observedGit{ExecRunner: harness.ExecRunner{Path: os.Getenv("PATH")}}
	workspaces := tasks.NewGitWorkspaces(r.root, r.records, observed)

	if _, err := workspaces.Prepare(t.Context(), assignment("task-1", ptr("owner/repo"))); err != nil {
		t.Fatalf("Prepare() failed: %v", err)
	}
	if err := workspaces.Release(t.Context(), "task-1"); err != nil {
		t.Fatalf("Release() failed: %v", err)
	}

	if len(observed.envs) == 0 {
		t.Fatal("git was never run")
	}
	for i, env := range observed.envs {
		if !slices.Contains(env, "GIT_TERMINAL_PROMPT=0") {
			t.Errorf("git command %d ran with environment %v, want GIT_TERMINAL_PROMPT=0", i, env)
		}
	}
}

func TestGitWorkspacesErrorsSayWhatGitPrintedOnStandardError(t *testing.T) {
	r := newRepos(t)
	r.record("session-1", "owner/repo", r.clone)
	observed := &observedGit{ExecRunner: harness.ExecRunner{Path: os.Getenv("PATH")}, failFetch: true}
	workspaces := tasks.NewGitWorkspaces(r.root, r.records, observed)

	_, err := workspaces.Prepare(t.Context(), assignment("task-1", ptr("owner/repo")))

	if err == nil || !strings.Contains(err.Error(), "terminal prompts disabled") {
		t.Errorf("Prepare() error = %v, want it to include git's standard error", err)
	}
}

func TestGitWorkspacesBoundTheStandardErrorInAnError(t *testing.T) {
	r := newRepos(t)
	r.record("session-1", "owner/repo", r.clone)
	long := &longStderr{ExecRunner: harness.ExecRunner{Path: os.Getenv("PATH")}}
	workspaces := tasks.NewGitWorkspaces(r.root, r.records, long)

	_, err := workspaces.Prepare(t.Context(), assignment("task-1", ptr("owner/repo")))

	if err == nil || len(err.Error()) > 2048 {
		t.Errorf("Prepare() error length = %d, want a bounded error", len(errString(err)))
	}
}

type longStderr struct{ harness.ExecRunner }

func (l *longStderr) Capture(ctx context.Context, env []string, program string, args ...string) ([]byte, []byte, error) {
	if slices.Contains(args, "get-url") {
		return []byte(gitHubURL + "\n"), nil, nil
	}
	if slices.Contains(args, "fetch") {
		return nil, []byte(strings.Repeat("x", 100000)), errors.New("exit status 128")
	}
	return l.ExecRunner.Capture(ctx, env, program, args...)
}

func errString(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}
