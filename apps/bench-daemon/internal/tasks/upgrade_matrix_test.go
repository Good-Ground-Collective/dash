package tasks_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// upgraded is a task an earlier version of the daemon left running, in a clone
// and a folder put in a state of their own before the new one starts.
type upgraded struct {
	t     *testing.T
	repos *repos
	task  standards.TaskAssignedV1
	dir   string
	// only is the name of the file that exists nowhere else, empty when there is
	// none.
	only string
}

func newUpgraded(t *testing.T, kind, clone, folder string) *upgraded {
	t.Helper()

	r := newRepos(t)
	r.record("session-1", "owner/repo", r.clone)
	task := assignment("task-1", ptr("owner/repo"))
	task.Payload.Kind, task.Payload.ClaimID = kind, "claim-1"
	if clone == "none" {
		task.Payload.Repository = nil
	}
	dir, err := r.workspaces(gitHubURL).Prepare(t.Context(), task)
	if err != nil {
		t.Fatal(err)
	}
	u := &upgraded{t: t, repos: r, task: task, dir: dir}

	switch folder {
	case "dirty":
		u.only = "dirty.txt"
		writeFile(t, filepath.Join(dir, u.only), "only copy")
	case "committed":
		u.only = "first.txt"
		writeFile(t, filepath.Join(dir, u.only), "only copy")
		if clone != "none" {
			git(t, dir, "add", u.only)
			git(t, dir, "commit", "-m", "unpushed")
		}
	case "empty":
		held, err := os.ReadDir(dir)
		if err != nil {
			t.Fatal(err)
		}
		for _, entry := range held {
			if err := os.RemoveAll(filepath.Join(dir, entry.Name())); err != nil {
				t.Fatal(err)
			}
		}
	case "gone":
		if err := os.RemoveAll(dir); err != nil {
			t.Fatal(err)
		}
	}
	forgetContainers(t, r.root)

	switch clone {
	case "moved":
		u.rename(r.clone, r.clone+".away")
	case "unmounted":
		u.rename(r.clone, r.clone+".away")
		if err := os.Mkdir(r.clone, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	return u
}

func (u *upgraded) rename(from, to string) {
	u.t.Helper()
	if err := os.Rename(from, to); err != nil {
		u.t.Fatal(err)
	}
}

// restore brings a clone that was moved or unmounted back.
func (u *upgraded) restore() {
	u.t.Helper()
	if !exists(u.repos.clone + ".away") {
		return
	}
	if err := os.RemoveAll(u.repos.clone); err != nil {
		u.t.Fatal(err)
	}
	u.rename(u.repos.clone+".away", u.repos.clone)
}

func exists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}

// kept says where the only copy of the task's work is, or nothing when it is
// lost.
func (u *upgraded) kept() string {
	u.t.Helper()
	switch {
	case exists(filepath.Join(u.dir, u.only)):
		return "folder"
	case exists(filepath.Join(u.repos.root, "kept", "task-1", u.only)):
		return "files"
	}
	for _, clone := range []string{u.repos.clone, u.repos.clone + ".away"} {
		show := exec.Command("git", "-C", clone, "show", upgradedBranch+":"+u.only)
		if printed, err := show.Output(); err == nil && string(printed) == "only copy" {
			return "branch"
		}
	}
	return ""
}

// wantTrue fails when what is told of the task's work is not so.
func (u *upgraded) wantTrue(told tasks.HostWork) {
	u.t.Helper()

	if told.Folder != "" && !exists(told.Folder) {
		u.t.Errorf("told the folder %s is kept, and it is not there", told.Folder)
	}
	if told.Files != "" && !exists(told.Files) {
		u.t.Errorf("told the files are in %s, and it is not there", told.Files)
	}
	if u.only == "" {
		return
	}
	where := u.kept()
	switch {
	case where == "":
		u.t.Errorf("%s is lost, told %+v", u.only, told)
	case where == "folder" && told.Folder != u.dir:
		u.t.Errorf("the work is in the folder, told %+v", told)
	case where == "files" && told.Files == "":
		u.t.Errorf("the work is in kept/, told %+v", told)
	case where == "branch" && !told.Unlisted && !slices.Contains(told.Branches, upgradedBranch):
		u.t.Errorf("the work is on the branch, told %+v", told)
	}
}

func eachUpgrade(t *testing.T, kind string, run func(t *testing.T, u *upgraded)) {
	for _, clone := range []string{"present", "moved", "unmounted", "none"} {
		for _, folder := range []string{"clean", "dirty", "committed", "empty", "gone"} {
			t.Run("clone "+clone+" folder "+folder, func(t *testing.T) {
				run(t, newUpgraded(t, kind, clone, folder))
			})
		}
	}
}

// TestATaskRunningAtTheUpgradeLosesNothingAndIsToldWhereItIs starts two
// daemons before Dash takes the result. A folder that cannot be saved is
// answered as a failure too, and an entry whose clone cannot be read stays, to
// be removed later.
func TestATaskRunningAtTheUpgradeLosesNothingAndIsToldWhereItIs(t *testing.T) {
	eachUpgrade(t, "research", func(t *testing.T, u *upgraded) {
		var told []tasks.HostWork
		for range 2 {
			w := u.repos.workspaces(gitHubURL)
			_ = w.ReleaseAll(t.Context(), time.Now())
			work, found := w.Interrupted("task-1")
			if !found && u.only != "" {
				t.Fatalf("Interrupted() = nothing, and %s is %q", u.only, u.kept())
			}
			u.wantTrue(work)
			told = append(told, work)
		}
		if diff := cmp.Diff(told[0], told[1]); diff != "" {
			t.Errorf("a second restart told otherwise (-first +second):\n%s", diff)
		}

		u.restore()
		w := u.repos.workspaces(gitHubURL)
		_ = w.ReleaseAll(t.Context(), time.Now())
		if err := w.ForgetInterrupted(t.Context(), nil); err != nil {
			t.Logf("ForgetInterrupted() = %v", err)
		}
		if u.only != "" && u.kept() == "" {
			t.Errorf("%s is lost once the clone is back and Dash holds the task no more", u.only)
		}
	})
}

func TestAChatKeptAtTheUpgradeLosesNothingAndIsToldWhereItIs(t *testing.T) {
	eachUpgrade(t, "chat", func(t *testing.T, u *upgraded) {
		var told []tasks.HostWork
		for range 2 {
			w := u.repos.workspaces(gitHubURL)
			if err := w.ReleaseAll(t.Context(), time.Now()); err != nil {
				t.Fatalf("ReleaseAll() = %v", err)
			}
			work, err := w.EndHostWork(t.Context(), u.task, false)
			if err != nil || work == nil {
				t.Fatalf("EndHostWork() = %+v, %v", work, err)
			}
			u.wantTrue(*work)
			told = append(told, *work)
		}
		if diff := cmp.Diff(told[0], told[1]); diff != "" {
			t.Errorf("asked again it told otherwise (-first +second):\n%s", diff)
		}

		w := u.repos.workspaces(gitHubURL)
		if err := w.HostWorkEnded(t.Context(), "task-1"); err != nil {
			t.Logf("HostWorkEnded() = %v", err)
		}
		u.restore()
		_ = w.Release(t.Context(), "task-1")
		if u.only != "" && u.kept() == "" {
			t.Errorf("%s is lost once Dash has the result and the clone is back", u.only)
		}
	})
}

func TestFilesMovedJustBeforeAStopAreStillToldOf(t *testing.T) {
	for _, kind := range []string{"chat", "research"} {
		t.Run(kind, func(t *testing.T) {
			u := newUpgraded(t, kind, "none", "dirty")
			moved := filepath.Join(u.repos.root, "kept", "task-1")
			if err := os.MkdirAll(filepath.Dir(moved), 0o700); err != nil {
				t.Fatal(err)
			}
			u.rename(u.dir, moved)
			path := filepath.Join(u.repos.root, "ledger.json")
			content, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			content = []byte(strings.Replace(string(content), `"taskId"`, `"moved": "`+moved+`", "taskId"`, 1))
			if err := os.WriteFile(path, content, 0o600); err != nil {
				t.Fatal(err)
			}

			work, err := u.repos.workspaces(gitHubURL).EndHostWork(t.Context(), u.task, false)

			if err != nil || work == nil || work.Files != moved {
				t.Errorf("EndHostWork() = %+v, %v, want the files in %s", work, err, moved)
			}
		})
	}
}

func TestAKeptFolderIsNotOverwrittenByAnotherClaim(t *testing.T) {
	u := newUpgraded(t, "research", "moved", "dirty")
	w := u.repos.workspaces(gitHubURL)
	_ = w.ReleaseAll(t.Context(), time.Now())

	if _, err := w.Prepare(t.Context(), u.task); err == nil {
		t.Error("Prepare() succeeded over a folder that could not be saved")
	}

	if u.kept() != "folder" {
		t.Errorf("the work is in %q, want the folder kept", u.kept())
	}
}
