package tasks_test

import (
	"bytes"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const upgradedBranch = "dash-task/task-1"

func (f *chatFixture) endHostWork(taskID string, sharedSession bool) *tasks.HostWork {
	f.t.Helper()

	work, err := f.workspaces.EndHostWork(f.t.Context(), chatAssignment(taskID), sharedSession)
	if err != nil {
		f.t.Fatalf("EndHostWork(%s) failed: %v", taskID, err)
	}
	return work
}

func (f *chatFixture) ended(taskID string) {
	f.t.Helper()

	if err := f.workspaces.HostWorkEnded(f.t.Context(), taskID); err != nil {
		f.t.Fatalf("HostWorkEnded(%s) failed: %v", taskID, err)
	}
}

// forgetContainers rewrites the ledger as a daemon that ran nothing in
// containers left it.
func forgetContainers(t *testing.T, root string) {
	t.Helper()

	path := filepath.Join(root, "ledger.json")
	content, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	content = bytes.Replace(content, []byte(`"containers": true,`), nil, 1)
	if err := os.WriteFile(path, content, 0o600); err != nil {
		t.Fatal(err)
	}
}

func scratchChat(taskID string) standards.TaskAssignedV1 {
	task := chatAssignment(taskID)
	task.Payload.Repository = nil
	return task
}

func TestAChatStartedOutsideAContainerEndsWithItsWorkOnItsBranch(t *testing.T) {
	f := newChatFixture(t)
	f.write("notes.txt", "unfinished")
	want := &tasks.HostWork{Clone: f.repos.clone, Branches: []string{upgradedBranch}}

	if diff := cmp.Diff(want, f.endHostWork("task-1", false)); diff != "" {
		t.Errorf("work (-want +got):\n%s", diff)
	}
	f.wantGone()
	if got := f.saved()["notes.txt"]; got != "unfinished" {
		t.Errorf("saved notes.txt = %q, want it saved", got)
	}

	if diff := cmp.Diff(want, f.endHostWork("task-1", false)); diff != "" {
		t.Errorf("asked again before Dash took it (-want +got):\n%s", diff)
	}
	f.ended("task-1")
	if entries := ledgerEntries(t, f.repos.root); len(entries) != 0 {
		t.Errorf("ledger = %+v, want the chat forgotten", entries)
	}
	if diff := cmp.Diff(want, f.endHostWork("task-1", false)); diff != "" {
		t.Errorf("asked with the chat forgotten (-want +got):\n%s", diff)
	}
}

func TestAChatStartedOutsideAContainerWithNothingUnsavedNamesNoBranch(t *testing.T) {
	f := newChatFixture(t)

	if diff := cmp.Diff(&tasks.HostWork{Clone: f.repos.clone}, f.endHostWork("task-1", false)); diff != "" {
		t.Errorf("work (-want +got):\n%s", diff)
	}
	f.wantGone()
}

func TestAShelvedChatIsToldTheBranchItsWorkIsOn(t *testing.T) {
	f := newChatFixture(t)
	f.write("notes.txt", "unfinished")
	f.shelve()

	got := f.endHostWork("task-1", false)

	if got == nil || !slices.Equal(got.Branches, []string{upgradedBranch}) {
		t.Errorf("work = %+v, want the saved branch", got)
	}
}

func TestAFolderThatCannotBeSavedAtTheUpgradeIsKeptUntilItCan(t *testing.T) {
	f := newChatFixture(t)
	f.write("notes.txt", "unfinished")
	away := f.repos.clone + ".away"
	if err := os.Rename(f.repos.clone, away); err != nil {
		t.Fatal(err)
	}

	got := f.endHostWork("task-1", false)
	if got == nil || got.Folder != f.dir {
		t.Fatalf("work = %+v, want the folder %s kept", got, f.dir)
	}
	f.ended("task-1")
	if _, err := os.Stat(filepath.Join(f.dir, "notes.txt")); err != nil {
		t.Errorf("Stat() = %v, want the file kept", err)
	}
	if entries := ledgerEntries(t, f.repos.root); len(entries) != 1 || entries[0].Ended == nil || !entries[0].Ended.Reported {
		t.Errorf("ledger = %+v, want the ended chat kept to be saved later", entries)
	}

	if err := os.Rename(away, f.repos.clone); err != nil {
		t.Fatal(err)
	}
	f.release()
	if got := f.saved()["notes.txt"]; got != "unfinished" {
		t.Errorf("saved notes.txt = %q, want it saved by the later clean-up", got)
	}
}

func TestAScratchChatStartedOutsideAContainerKeepsItsFiles(t *testing.T) {
	cases := []struct {
		name  string
		clean func(w *tasks.GitWorkspaces, taskID string) error
	}{
		{"at its next claim", func(w *tasks.GitWorkspaces, taskID string) error {
			_, err := w.EndHostWork(t.Context(), scratchChat(taskID), false)
			return err
		}},
		{"when it is closed first", func(w *tasks.GitWorkspaces, taskID string) error {
			return w.Release(t.Context(), taskID)
		}},
		{"when it expires first", func(w *tasks.GitWorkspaces, taskID string) error {
			return w.Shelve(t.Context(), taskID)
		}},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			r := newRepos(t)
			w := r.workspaces(gitHubURL)
			dir, err := w.Prepare(t.Context(), scratchChat("task-1"))
			if err != nil {
				t.Fatal(err)
			}
			writeFile(t, filepath.Join(dir, "draft.md"), "only copy")
			forgetContainers(t, r.root)
			w = r.workspaces(gitHubURL)

			if err := test.clean(w, "task-1"); err != nil {
				t.Fatalf("clean-up failed: %v", err)
			}
			if err := w.ReleaseAll(t.Context(), time.Now()); err != nil {
				t.Fatalf("ReleaseAll() failed: %v", err)
			}

			content, err := os.ReadFile(filepath.Join(r.root, "kept", "task-1", "draft.md"))
			if err != nil || string(content) != "only copy" {
				t.Errorf("kept draft.md = %q, %v, want the only copy", content, err)
			}
		})
	}
}

func TestAnEmptyScratchChatStartedOutsideAContainerIsRemoved(t *testing.T) {
	r := newRepos(t)
	w := r.workspaces(gitHubURL)
	dir, err := w.Prepare(t.Context(), scratchChat("task-1"))
	if err != nil {
		t.Fatal(err)
	}

	got, err := w.EndHostWork(t.Context(), scratchChat("task-1"), false)

	if err != nil || got == nil || got.Files != "" || got.Folder != "" {
		t.Errorf("EndHostWork() = %+v, %v, want nothing kept", got, err)
	}
	if _, err := os.Lstat(dir); !os.IsNotExist(err) {
		t.Errorf("Lstat(%s) = %v, want the folder gone", dir, err)
	}
}

func TestAResearchTaskRunningAtARestartHasItsWorkSaved(t *testing.T) {
	r := newRepos(t)
	r.record("session-1", "owner/repo", r.clone)
	w := r.workspaces(gitHubURL)
	task := assignment("task-1", ptr("owner/repo"))
	task.Payload.Kind, task.Payload.ClaimID = "research", "claim-1"
	dir, err := w.Prepare(t.Context(), task)
	if err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(dir, "finding.md"), "found")

	if err := w.ReleaseAll(t.Context(), time.Now()); err != nil {
		t.Fatalf("ReleaseAll() failed: %v", err)
	}

	if _, err := os.Lstat(dir); !os.IsNotExist(err) {
		t.Errorf("Lstat(%s) = %v, want the folder gone", dir, err)
	}
	if got := git(t, r.clone, "show", upgradedBranch+":finding.md"); got != "found" {
		t.Errorf("saved finding.md = %q, want it saved", got)
	}
	work, found := w.Interrupted("task-1")
	if !found || !slices.Equal(work.Branches, []string{upgradedBranch}) {
		t.Errorf("Interrupted() = %+v, %t, want the saved branch", work, found)
	}
}

func TestAuthorIsWhatGitInTheOwnersCloneSays(t *testing.T) {
	f := newChatFixture(t)
	const name = `-Zoë "Z" O'Neil`
	git(t, f.repos.clone, "config", "user.name", name)
	git(t, f.repos.clone, "config", "user.email", "zoe@example.test\n"+strings.Repeat("x", 600))

	got := f.workspaces.Author(t.Context(), "task-1")

	if got.Name != name || len([]rune(got.Email)) != 256 || strings.Contains(got.Email, "\n") {
		t.Errorf("Author() = %+v, want the clone's values, bounded and with no control character", got)
	}
}

func TestBoxedRunnerIsToldWhoCommits(t *testing.T) {
	b := newContainerBench(t, done)
	b.server.QueueTask("authored")

	b.start()
	b.waitForResult()

	boxed, _ := b.startLine()["boxed"].(map[string]any)
	want := map[string]any{"name": "Test", "email": "test@example.com"}
	if diff := cmp.Diff(want, boxed["gitAuthor"]); diff != "" {
		t.Errorf("gitAuthor (-want +got):\n%s", diff)
	}
}

func TestAChatFromBeforeTheUpgradeEndsWithAMessageAndNoCredentials(t *testing.T) {
	b := newContainerBench(t, done)
	id := b.server.QueueChat("older")
	b.server.HoldSession(id, "session-old")
	b.server.RefuseRunCredentials("credentials_revoked")
	held := standards.TaskAssignedV1{Payload: standards.TaskAssignedV1Payload{TaskID: id, ClaimID: "claim-old", Kind: "chat"}}
	dir, err := b.workspaces.Prepare(t.Context(), held)
	if err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(dir, "draft.md"), "only copy")

	b.start()
	got := b.waitForResult().Payload

	if got.Failure == nil || got.Failure.Code != "host_chat_ended" {
		t.Fatalf("result = %s %+v, want failed with host_chat_ended", got.Outcome, got.Failure)
	}
	for _, said := range []string{"Start a new chat", "files are kept in "} {
		if !strings.Contains(got.Failure.Message, said) {
			t.Errorf("message = %q, want it to say %q", got.Failure.Message, said)
		}
	}
	b.wantNoHostRunner()
	if created := b.engine.created(); len(created) != 0 {
		t.Errorf("containers = %v, want none", created)
	}
}

func TestASlowContainerStartKeepsTheLeaseAndHearsACancel(t *testing.T) {
	b := newContainerBench(t, deaf)
	starting, release := make(chan struct{}), make(chan struct{})
	b.engine.fails = func(step, name string) bool {
		if step == "start" && strings.HasSuffix(name, ".task.runner") {
			close(starting)
			<-release
		}
		return false
	}
	id := b.server.QueueTask("slow")

	b.start()
	select {
	case <-starting:
	case <-time.After(30 * time.Second):
		t.Fatal("the runner's container was never started")
	}
	renewed := b.link.renewed()
	waitFor(t, "renewals while the container starts", func() bool { return b.link.renewed() >= renewed+3 })
	b.server.RequestTaskCancel(id)
	renewed = b.link.renewed()
	waitFor(t, "the cancel to be heard", func() bool { return b.link.renewed() >= renewed+2 })
	close(release)

	got := b.waitForResult().Payload
	if got.Outcome != standards.TaskResultV1PayloadOutcomeCancelled {
		t.Errorf("result = %s %+v, want cancelled", got.Outcome, got.Failure)
	}
	b.wantNothingLeft()
	if b.startLine() != nil {
		t.Error("a cancelled task's runner was sent its start line")
	}
}
