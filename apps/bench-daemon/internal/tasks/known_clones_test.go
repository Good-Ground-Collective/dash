package tasks_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

// configuredRemote answers each clone's configured origin, except that the bare
// origin on disk stands for gitHubURL, so a clone whose remote is changed
// answers its new one.
type configuredRemote struct {
	harness.ExecRunner

	origin string
}

func (c configuredRemote) Capture(ctx context.Context, env []string, program string, args ...string) ([]byte, []byte, error) {
	at := slices.Index(args, "get-url")
	if at < 0 {
		return c.ExecRunner.Capture(ctx, env, program, args...)
	}
	asked := append(slices.Clone(args[:at-1]), "config", "--get", "remote.origin.url")
	printed, stderr, err := c.ExecRunner.Capture(ctx, env, program, asked...)
	if err == nil && strings.TrimSpace(string(printed)) == c.origin {
		return []byte(gitHubURL + "\n"), nil, nil
	}
	return printed, stderr, err
}

// restartedWorkspaces is what a daemon that just started has over r's folders.
func (r *repos) restartedWorkspaces() *tasks.GitWorkspaces {
	return tasks.NewGitWorkspaces(r.root, r.records, configuredRemote{
		ExecRunner: harness.ExecRunner{Path: os.Getenv("PATH")},
		origin:     r.origin,
	})
}

func (r *repos) cloneInto(path string) string {
	r.t.Helper()

	git(r.t, filepath.Dir(r.clone), "clone", r.origin, path)
	return path
}

func (r *repos) endMission(sessionID string) {
	r.t.Helper()

	if err := os.Remove(filepath.Join(r.records, sessionID+".json")); err != nil {
		r.t.Fatal(err)
	}
}

func (r *repos) see(workspaces *tasks.GitWorkspaces) {
	r.t.Helper()

	if err := workspaces.SeeClones(r.t.Context()); err != nil {
		r.t.Fatalf("SeeClones() failed: %v", err)
	}
}

// seeMission is a mission in clone that was seen while open and has ended.
func (r *repos) seeMission(workspaces *tasks.GitWorkspaces, sessionID, clone string) {
	r.t.Helper()

	r.record(sessionID, "owner/repo", clone)
	r.see(workspaces)
	r.endMission(sessionID)
}

// preparedIn prepares a task for repository and answers the clone it was
// attached to.
func (r *repos) preparedIn(workspaces *tasks.GitWorkspaces, taskID, repository string) string {
	r.t.Helper()

	if _, err := workspaces.Prepare(r.t.Context(), assignment(taskID, &repository)); err != nil {
		r.t.Fatalf("Prepare(%s) failed: %v", taskID, err)
	}
	for _, entry := range ledgerEntries(r.t, r.root) {
		if entry.TaskID == taskID {
			return entry.Clone
		}
	}
	r.t.Fatalf("the ledger has no entry for %s", taskID)
	return ""
}

type storedClone struct {
	Clone      string `json:"clone"`
	Repository string `json:"repository"`
}

func (r *repos) clonesFile() string { return filepath.Join(r.root, "clones.json") }

func (r *repos) storedClones() []storedClone {
	r.t.Helper()

	content, err := os.ReadFile(r.clonesFile())
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		r.t.Fatal(err)
	}
	var stored struct {
		Clones []storedClone `json:"clones"`
	}
	if err := json.Unmarshal(content, &stored); err != nil {
		r.t.Fatalf("parse %s: %v\n%s", r.clonesFile(), err, content)
	}
	return stored.Clones
}

func (r *repos) storeClones(content string) {
	r.t.Helper()

	if err := os.MkdirAll(r.root, 0o700); err != nil {
		r.t.Fatal(err)
	}
	if err := os.WriteFile(r.clonesFile(), []byte(content), 0o600); err != nil {
		r.t.Fatal(err)
	}
}

func TestGitWorkspacesFindTheCloneOfAMissionThatEnded(t *testing.T) {
	cases := []struct {
		name       string
		restart    bool
		repository string
	}{
		{name: "in the same daemon", repository: "owner/repo"},
		{name: "after a restart", restart: true, repository: "owner/repo"},
		{name: "asked for in another case", restart: true, repository: "Owner/Repo"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := newRepos(t)
			mission := filepath.Join(filepath.Dir(r.clone), "mission")
			git(t, r.clone, "worktree", "add", "--detach", mission)
			workspaces := r.restartedWorkspaces()
			r.seeMission(workspaces, "session-1", mission)
			git(t, r.clone, "worktree", "remove", "--force", mission)
			if tc.restart {
				workspaces = r.restartedWorkspaces()
			}

			if got := r.preparedIn(workspaces, "task-1", tc.repository); got != r.clone {
				t.Errorf("Prepare(%s) used the clone %s, want %s", tc.repository, got, r.clone)
			}
		})
	}
}

func TestGitWorkspacesDoNotUseARememberedCloneThatChanged(t *testing.T) {
	cases := []struct {
		name   string
		change func(t *testing.T, r *repos, clone string)
	}{
		{name: "moved", change: func(t *testing.T, _ *repos, clone string) {
			t.Helper()
			if err := os.Rename(clone, clone+"-moved"); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "deleted", change: func(t *testing.T, _ *repos, clone string) {
			t.Helper()
			if err := os.RemoveAll(clone); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "given another remote", change: func(t *testing.T, _ *repos, clone string) {
			t.Helper()
			git(t, clone, "remote", "set-url", "origin", "https://github.com/owner/other.git")
		}},
		{name: "no longer a repository inside one of the same remote", change: func(t *testing.T, _ *repos, clone string) {
			t.Helper()
			if err := os.RemoveAll(filepath.Join(clone, ".git")); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "replaced by a link to another clone", change: func(t *testing.T, r *repos, clone string) {
			t.Helper()
			other := r.cloneInto(filepath.Join(filepath.Dir(r.clone), "other"))
			if err := os.RemoveAll(clone); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(other, clone); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "replaced by a linked worktree", change: func(t *testing.T, r *repos, clone string) {
			t.Helper()
			other := r.cloneInto(filepath.Join(filepath.Dir(r.clone), "other"))
			if err := os.RemoveAll(clone); err != nil {
				t.Fatal(err)
			}
			git(t, other, "worktree", "add", "--detach", clone)
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := newRepos(t)
			outer := r.cloneInto(filepath.Join(filepath.Dir(r.clone), "outer"))
			inner := r.cloneInto(filepath.Join(outer, "inner"))
			r.seeMission(r.restartedWorkspaces(), "session-1", inner)
			tc.change(t, r, inner)

			_, err := r.restartedWorkspaces().Prepare(t.Context(), assignment("task-1", ptr("owner/repo")))

			if !errors.Is(err, tasks.ErrNoClone) {
				t.Errorf("Prepare() error = %v, want ErrNoClone", err)
			}
		})
	}
}

func TestGitWorkspacesPreferTheCloneOfAnOpenMissionToARememberedOne(t *testing.T) {
	r := newRepos(t)
	open := r.cloneInto(filepath.Join(filepath.Dir(r.clone), "open"))
	workspaces := r.restartedWorkspaces()
	r.seeMission(workspaces, "session-1", r.clone)
	r.record("session-2", "owner/repo", open)

	if got := r.preparedIn(workspaces, "task-1", "owner/repo"); got != open {
		t.Errorf("Prepare() used the clone %s, want the open mission's %s", got, open)
	}
}

func TestGitWorkspacesPreferTheCloneSeenLast(t *testing.T) {
	r := newRepos(t)
	second := r.cloneInto(filepath.Join(filepath.Dir(r.clone), "second"))
	workspaces := r.restartedWorkspaces()
	r.seeMission(workspaces, "session-1", r.clone)
	r.seeMission(workspaces, "session-2", second)

	if got := r.preparedIn(workspaces, "task-1", "owner/repo"); got != second {
		t.Errorf("Prepare() used the clone %s, want %s", got, second)
	}
	r.seeMission(workspaces, "session-3", r.clone)
	if got := r.preparedIn(workspaces, "task-2", "owner/repo"); got != r.clone {
		t.Errorf("Prepare() used the clone %s once it was seen again, want %s", got, r.clone)
	}
	want := []storedClone{{Clone: r.clone, Repository: "owner/repo"}, {Clone: second, Repository: "owner/repo"}}
	if diff := cmp.Diff(want, r.storedClones()); diff != "" {
		t.Errorf("clones.json (-want +got):\n%s", diff)
	}
}

func TestGitWorkspacesRememberNothingInsideTheTaskFolders(t *testing.T) {
	cases := []struct {
		name string
		cwd  func(t *testing.T, r *repos, taskFolder string) string
	}{
		{name: "a task's worktree", cwd: func(t *testing.T, r *repos, taskFolder string) string {
			t.Helper()
			git(t, r.clone, "worktree", "add", "--detach", taskFolder)
			return taskFolder
		}},
		{name: "a clone inside a task's folder", cwd: func(_ *testing.T, r *repos, taskFolder string) string {
			return r.cloneInto(filepath.Join(taskFolder, "inner"))
		}},
		{name: "a link to a task's worktree", cwd: func(t *testing.T, r *repos, taskFolder string) string {
			t.Helper()
			git(t, r.clone, "worktree", "add", "--detach", taskFolder)
			return linkTo(t, taskFolder, filepath.Join(filepath.Dir(r.clone), "link"))
		}},
		{name: "a link to a clone inside a task's folder", cwd: func(t *testing.T, r *repos, taskFolder string) string {
			t.Helper()
			inner := r.cloneInto(filepath.Join(taskFolder, "inner"))
			return linkTo(t, inner, filepath.Join(filepath.Dir(r.clone), "link"))
		}},
		{name: "a link in a task's folder to a clone outside", cwd: func(t *testing.T, r *repos, taskFolder string) string {
			t.Helper()
			if err := os.MkdirAll(taskFolder, 0o700); err != nil {
				t.Fatal(err)
			}
			return linkTo(t, r.clone, filepath.Join(taskFolder, "link"))
		}},
		{name: "a worktree outside of a clone inside a task's folder", cwd: func(t *testing.T, r *repos, taskFolder string) string {
			t.Helper()
			inner := r.cloneInto(filepath.Join(taskFolder, "inner"))
			outside := filepath.Join(filepath.Dir(r.clone), "outside")
			git(t, inner, "worktree", "add", "--detach", outside)
			return outside
		}},
		{name: "a task's folder spelled in another case", cwd: func(t *testing.T, r *repos, taskFolder string) string {
			t.Helper()
			r.cloneInto(filepath.Join(taskFolder, "inner"))
			spelled := filepath.Join(filepath.Dir(r.root), "TASKS", "task-0", "inner")
			if _, err := os.Stat(spelled); err != nil {
				t.Skip("this file system tells names of another case apart")
			}
			return spelled
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := newRepos(t)
			if err := os.MkdirAll(r.root, 0o700); err != nil {
				t.Fatal(err)
			}
			r.record("session-1", "owner/repo", tc.cwd(t, r, filepath.Join(r.root, "task-0")))

			r.see(r.restartedWorkspaces())

			if got := r.storedClones(); len(got) != 0 {
				t.Errorf("clones.json = %v, want nothing remembered", got)
			}
		})
	}
}

func linkTo(t *testing.T, target, link string) string {
	t.Helper()

	if err := os.Symlink(target, link); err != nil {
		t.Fatal(err)
	}
	return link
}

func TestGitWorkspacesDoNotUseARememberedCloneInsideTheTaskFolders(t *testing.T) {
	r := newRepos(t)
	if err := os.MkdirAll(r.root, 0o700); err != nil {
		t.Fatal(err)
	}
	inner := r.cloneInto(filepath.Join(r.root, "task-0"))
	r.storeClones(fmt.Sprintf(`{"clones":[{"clone":%q,"repository":"owner/repo"}]}`, inner))

	_, err := r.restartedWorkspaces().Prepare(t.Context(), assignment("task-1", ptr("owner/repo")))

	if !errors.Is(err, tasks.ErrNoClone) {
		t.Errorf("Prepare() error = %v, want ErrNoClone", err)
	}
}

func TestGitWorkspacesDoNotReadTheRecordsOfARunsOwnState(t *testing.T) {
	r := newRepos(t)
	benchWide := r.records
	r.records = filepath.Join(filepath.Dir(r.root), "runs", "task-0", "state", "missions")
	if err := os.MkdirAll(r.records, 0o700); err != nil {
		t.Fatal(err)
	}
	r.record("session-1", "owner/repo", r.clone)
	r.records = benchWide
	workspaces := r.restartedWorkspaces()

	r.see(workspaces)

	if got := r.storedClones(); len(got) != 0 {
		t.Errorf("clones.json = %v, want nothing remembered", got)
	}
}

func TestGitWorkspacesKeepTheFiftyClonesSeenLast(t *testing.T) {
	r := newRepos(t)
	var held []storedClone
	for i := range 50 {
		held = append(held, storedClone{Clone: fmt.Sprintf("/gone/%d", i), Repository: "owner/gone"})
	}
	content, err := json.Marshal(map[string][]storedClone{"clones": held})
	if err != nil {
		t.Fatal(err)
	}
	r.storeClones(string(content))
	r.record("session-1", "owner/repo", r.clone)

	r.see(r.restartedWorkspaces())

	want := append([]storedClone{{Clone: r.clone, Repository: "owner/repo"}}, held[:49]...)
	if diff := cmp.Diff(want, r.storedClones()); diff != "" {
		t.Errorf("clones.json (-want +got):\n%s", diff)
	}
}

func TestGitWorkspacesKeepTheKnownClonesPrivate(t *testing.T) {
	r := newRepos(t)
	r.record("session-1", "owner/repo", r.clone)

	r.see(r.restartedWorkspaces())

	for path, want := range map[string]os.FileMode{r.root: 0o700, r.clonesFile(): 0o600} {
		info, err := os.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
		if got := info.Mode().Perm(); got != want {
			t.Errorf("mode of %s = %o, want %o", path, got, want)
		}
	}
}

func TestGitWorkspacesWriteTheKnownClonesOnlyWhenTheyChange(t *testing.T) {
	r := newRepos(t)
	r.record("session-1", "owner/repo", r.clone)
	workspaces := r.restartedWorkspaces()
	r.see(workspaces)
	before, err := os.Stat(r.clonesFile())
	if err != nil {
		t.Fatal(err)
	}

	r.see(workspaces)
	r.endMission("session-1")
	r.see(workspaces)

	after, err := os.Stat(r.clonesFile())
	if err != nil {
		t.Fatal(err)
	}
	if !os.SameFile(before, after) {
		t.Error("clones.json was replaced though its list did not change")
	}
}

func TestGitWorkspacesReplaceACorruptListOfClones(t *testing.T) {
	r := newRepos(t)
	r.storeClones("{not json")
	workspaces := r.restartedWorkspaces()

	_, err := workspaces.Prepare(t.Context(), assignment("task-1", ptr("owner/repo")))

	if !errors.Is(err, tasks.ErrNoClone) {
		t.Errorf("Prepare() error = %v, want ErrNoClone", err)
	}
	r.see(workspaces)
	if got := r.storedClones(); len(got) != 0 {
		t.Errorf("clones.json = %v, want an empty list", got)
	}
}

func TestGitWorkspacesLeaveAListOfClonesTheyCannotRead(t *testing.T) {
	r := newRepos(t)
	if err := os.MkdirAll(r.clonesFile(), 0o700); err != nil {
		t.Fatal(err)
	}
	r.record("session-1", "owner/repo", r.clone)
	workspaces := r.restartedWorkspaces()

	if err := workspaces.SeeClones(t.Context()); err == nil {
		t.Error("SeeClones() succeeded, want the failure to read the list")
	}
	if info, err := os.Stat(r.clonesFile()); err != nil || !info.IsDir() {
		t.Errorf("Stat(%s) = %v, %v, want it left alone", r.clonesFile(), info, err)
	}
	if got := r.preparedIn(workspaces, "task-1", "owner/repo"); got != r.clone {
		t.Errorf("Prepare() used the clone %s, want the open mission's %s", got, r.clone)
	}
	r.endMission("session-1")
	_, err := workspaces.Prepare(t.Context(), assignment("task-2", ptr("owner/repo")))
	if !errors.Is(err, tasks.ErrNoClone) {
		t.Errorf("Prepare() error = %v, want ErrNoClone", err)
	}
}

// seeingWorkspaces says when the Supervisor has had the clones seen.
type seeingWorkspaces struct {
	*watchedWorkspaces

	seen chan struct{}
}

func (w seeingWorkspaces) SeeClones(context.Context) error {
	select {
	case w.seen <- struct{}{}:
	default:
	}
	return nil
}

func TestSupervisorSeesTheBenchsClonesAsItRuns(t *testing.T) {
	b := newBench(t, "done")
	seen := make(chan struct{}, 1)
	b.supervisor.Workspaces = seeingWorkspaces{watchedWorkspaces: b.workspaces, seen: seen}
	b.start()

	select {
	case <-seen:
	case <-t.Context().Done():
		t.Fatal("the Supervisor never had the clones seen")
	}
}
