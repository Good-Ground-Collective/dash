package tasks_test

import (
	"context"
	"errors"
	"math"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// upgradeBench is a bench that runs tasks in containers, over the clones and
// folders of an earlier daemon that ran them on this machine.
type upgradeBench struct {
	*containerBench

	repos *repos
}

func newUpgradeBench(t *testing.T) *upgradeBench {
	t.Helper()

	b := &upgradeBench{containerBench: newContainerBench(t, done), repos: newRepos(t)}
	b.repos.record("session-0", "owner/repo", b.repos.clone)
	b.link.repository = new("owner/repo")
	b.renew()
	return b
}

// renew puts a daemon that has not started yet over what is on disk and in Dash.
func (b *upgradeBench) renew() {
	old := b.supervisor
	b.workspaces = b.repos.workspaces(gitHubURL)
	b.workspaces.Boxes = b.builder
	b.builder.Records = b.workspaces
	boxing := *old.Boxing
	boxing.Workspaces = b.workspaces
	b.supervisor = &tasks.Supervisor{
		Link: old.Link, Runner: old.Runner, Workspaces: b.workspaces, States: old.States, Out: old.Out,
		Plugins: old.Plugins, Env: old.Env, Environ: old.Environ, Stacks: old.Stacks, Boxing: &boxing,
		PollEvery: old.PollEvery, MessagePoll: old.MessagePoll, LeaseEvery: old.LeaseEvery, CancelGrace: old.CancelGrace,
		ResultRetry: old.ResultRetry, RefusedPoll: old.RefusedPoll, LimitGrace: old.LimitGrace,
	}
}

// hold leaves a task as an earlier daemon that died had it: its folder on this
// machine, a ledger that daemon wrote and, for a research task, the claim. A
// chat is offered again, as one its owner writes to is. An empty repository is
// a task with none.
func (b *upgradeBench) hold(kind, repository string) (id, dir string) {
	b.t.Helper()

	if kind == "chat" {
		id = b.server.QueueChat("older")
		b.server.HoldSession(id, "session-old")
	} else {
		id = b.server.QueueTask("older")
		if _, err := b.link.Link.ClaimTask(b.t.Context(), id); err != nil {
			b.t.Fatal(err)
		}
	}
	task := standards.TaskAssignedV1{Payload: standards.TaskAssignedV1Payload{TaskID: id, ClaimID: "claim-" + id, Kind: kind}}
	if repository != "" {
		task.Payload.Repository = &repository
	} else {
		b.link.rework = func(payload *standards.TaskAssignedV1Payload) { payload.Repository = nil }
	}
	dir, err := b.repos.workspaces(gitHubURL).Prepare(b.t.Context(), task)
	if err != nil {
		b.t.Fatal(err)
	}
	forgetContainers(b.t, b.repos.root)
	return id, dir
}

func (b *upgradeBench) failResults(count int) {
	b.link.mu.Lock()
	defer b.link.mu.Unlock()
	b.link.resultFailures = count
}

// lifeDashHearsNothingOf runs a daemon whose results never reach Dash, until it
// gives up on one, and puts another in its place.
func (b *upgradeBench) lifeDashHearsNothingOf() {
	b.t.Helper()

	b.failResults(math.MaxInt)
	stop := b.start()
	waitFor(b.t, "the daemon to give up on the result", func() bool {
		return strings.Contains(b.output.String(), "could not report the result")
	})
	stop()
	if got := b.server.TaskResults(); len(got) != 0 {
		b.t.Fatalf("Dash took %d results, want none yet", len(got))
	}
	b.failResults(0)
	b.renew()
}

func (b *upgradeBench) entries() []tasks.LedgerEntry {
	b.t.Helper()
	return ledgerEntries(b.t, b.repos.root)
}

func (b *upgradeBench) wantForgotten() {
	b.t.Helper()
	waitFor(b.t, "the ledger to hold nothing", func() bool { return len(b.entries()) == 0 })
}

// wantFailed waits for the one result and answers its message.
func (b *upgradeBench) wantFailed(id, code string) string {
	b.t.Helper()

	got := b.waitForResult().Payload
	if got.TaskID != id || got.Failure == nil || got.Failure.Code != code {
		b.t.Fatalf("result = %s %s %+v, want %s failed with %s", got.TaskID, got.Outcome, got.Failure, id, code)
	}
	return got.Failure.Message
}

func TestAResearchTaskHeldAtTheUpgradeIsReportedWithItsBranch(t *testing.T) {
	for _, restarted := range []bool{false, true} {
		name := "at the first start"
		if restarted {
			name = "at a second start, as Dash never had the result"
		}
		t.Run(name, func(t *testing.T) {
			b := newUpgradeBench(t)
			id, dir := b.hold("research", "owner/repo")
			git(t, dir, "checkout", "-b", "findings")
			(&chatFixture{t: t, repos: b.repos}).commit(dir, "made.txt", "made")
			writeFile(t, filepath.Join(dir, "draft.md"), "only copy")
			if restarted {
				b.lifeDashHearsNothingOf()
			}

			b.start()
			message := b.wantFailed(id, "daemon_restarted")

			for _, said := range []string{"on the branch dash-task/" + id + " of the clone at " + b.repos.clone, "on the branch findings of"} {
				if !strings.Contains(message, said) {
					t.Errorf("message = %q, want it to say %q", message, said)
				}
			}
			if got := git(t, b.repos.clone, "show", "dash-task/"+id+":draft.md"); got != "only copy" {
				t.Errorf("saved draft.md = %q", got)
			}
			b.wantForgotten()
			if exists(dir) {
				t.Errorf("the folder %s is still there", dir)
			}
			b.wantNoHostRunner()
		})
	}
}

func TestWhatWasKeptToTellOfATaskGoesOnceDashHoldsItNoMore(t *testing.T) {
	b := newUpgradeBench(t)
	id, dir := b.hold("research", "owner/repo")
	writeFile(t, filepath.Join(dir, "draft.md"), "only copy")
	b.lifeDashHearsNothingOf()
	if entries := b.entries(); len(entries) != 1 {
		t.Fatalf("ledger = %+v, want the task kept to be told of", entries)
	}
	b.server.ExpireTaskLease(id)

	b.start()

	b.wantForgotten()
	if got := git(t, b.repos.clone, "show", "dash-task/"+id+":draft.md"); got != "only copy" {
		t.Errorf("saved draft.md = %q", got)
	}
	if got := b.server.TaskResults(); len(got) != 0 {
		t.Errorf("Dash took %d results for a task it does not hold", len(got))
	}
}

func TestAFolderThatCannotBeMovedAsideIsKeptAndMovedLater(t *testing.T) {
	cases := []struct{ kind, code string }{{"research", "daemon_restarted"}, {"chat", "host_chat_ended"}}
	for _, test := range cases {
		t.Run(test.kind, func(t *testing.T) {
			b := newUpgradeBench(t)
			id, dir := b.hold(test.kind, "")
			draft := filepath.Join(dir, "draft.md")
			writeFile(t, draft, "only copy")
			kept := filepath.Join(b.repos.root, "kept")
			if err := os.WriteFile(kept, []byte("in the way"), 0o600); err != nil {
				t.Fatal(err)
			}

			stop := b.start()
			message := b.wantFailed(id, test.code)
			waitFor(t, "the daemon to be done with the result", func() bool {
				return !strings.Contains(message, "kept at "+dir) || strings.Contains(b.output.String(), "reported failed")
			})
			stop()

			if !strings.Contains(message, "folder is kept at "+dir) {
				t.Errorf("message = %q, want it to name the folder %s", message, dir)
			}
			if got, err := os.ReadFile(draft); err != nil || string(got) != "only copy" {
				t.Fatalf("draft.md = %q, %v, want it kept", got, err)
			}

			if err := os.Remove(kept); err != nil {
				t.Fatal(err)
			}
			if err := b.repos.workspaces(gitHubURL).Release(t.Context(), id); err != nil {
				t.Fatalf("the later clean-up failed: %v", err)
			}
			if got, err := os.ReadFile(filepath.Join(kept, id, "draft.md")); err != nil || string(got) != "only copy" {
				t.Errorf("kept draft.md = %q, %v, want it moved", got, err)
			}
		})
	}
}

// TestAnEndedChatsFilesAreMovedAsideWhateverDaemonMadeItsFolder covers a chat
// that ran on this machine under a daemon that also runs containers.
func TestAnEndedChatsFilesAreMovedAsideWhateverDaemonMadeItsFolder(t *testing.T) {
	r := newRepos(t)
	w := r.workspaces(gitHubURL)
	dir, err := w.Prepare(t.Context(), scratchChat("task-1"))
	if err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(dir, "draft.md"), "only copy")
	kept := filepath.Join(r.root, "kept")
	writeFile(t, kept, "in the way")
	work, err := w.EndHostWork(t.Context(), scratchChat("task-1"), false)
	if err != nil || work == nil || work.Folder != dir {
		t.Fatalf("EndHostWork() = %+v, %v, want the folder kept", work, err)
	}
	if err := w.HostWorkEnded(t.Context(), "task-1"); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(kept); err != nil {
		t.Fatal(err)
	}

	if err := w.Release(t.Context(), "task-1"); err != nil {
		t.Fatalf("Release() failed: %v", err)
	}

	if got, err := os.ReadFile(filepath.Join(kept, "task-1", "draft.md")); err != nil || string(got) != "only copy" {
		t.Errorf("kept draft.md = %q, %v, want it moved", got, err)
	}
}

func TestATaskWhoseLeftoverRunnerCannotBeStoppedKeepsItsFolder(t *testing.T) {
	saved := func(b *upgradeBench, id string) string {
		return git(b.t, b.repos.clone, "show", "dash-task/"+id+":draft.md")
	}
	cases := []struct {
		name, kind, repository, code, retried string
		later                                 func(b *upgradeBench, id string) string
	}{
		{"with a clone", "research", "owner/repo", "daemon_restarted", "when the bench daemon next starts. Once", saved},
		{"a chat", "chat", "owner/repo", "host_chat_ended", "every hour, and when the bench daemon next starts. Once", saved},
		{"with no repository", "research", "", "daemon_restarted", "when the bench daemon next starts. Once", func(b *upgradeBench, id string) string {
			got, err := os.ReadFile(filepath.Join(b.repos.root, "kept", id, "draft.md"))
			if err != nil {
				b.t.Error(err)
			}
			return string(got)
		}},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			b := newUpgradeBench(t)
			id, dir := b.hold(test.kind, test.repository)
			writeFile(t, filepath.Join(dir, "draft.md"), "only copy")
			runner := tasks.RunnerProcess{PID: 1 << 30, Group: 1 << 30, Started: "never-started"}
			if err := (&tasks.Ledger{Path: filepath.Join(b.repos.root, "ledger.json")}).SetRunner(id, runner); err != nil {
				t.Fatal(err)
			}
			forgetContainers(t, b.repos.root)
			stopped := false
			stop := func(_ context.Context, got tasks.RunnerProcess, _ time.Duration) error {
				if got != runner {
					t.Errorf("asked to stop %+v, want %+v", got, runner)
				}
				if stopped {
					return nil
				}
				return errors.New("operation not permitted")
			}
			b.workspaces.StopRunnersWith(stop)

			end := b.start()
			message := b.wantFailed(id, test.code)
			waitFor(t, "the daemon to leave the folder", func() bool {
				return strings.Contains(b.output.String(), "so the folder of task "+id+" is left")
			})
			if test.kind == "chat" {
				waitFor(t, "the result to be noted as taken", func() bool {
					entries := b.entries()
					return len(entries) == 1 && entries[0].Ended != nil && entries[0].Ended.Reported
				})
			}
			end()

			for _, said := range []string{"could not be stopped", "left at " + dir, "tries again " + test.retried + " the runner has ended"} {
				if !strings.Contains(message, said) {
					t.Errorf("message = %q, want it to say %q", message, said)
				}
			}
			if !exists(filepath.Join(dir, "draft.md")) {
				t.Fatal("the folder was taken away while its runner may still write there")
			}

			restarted := func() *tasks.GitWorkspaces {
				next := b.repos.workspaces(gitHubURL)
				next.StopRunnersWith(stop)
				return next
			}
			if test.kind == "chat" {
				still := restarted()
				if err := still.ReleaseAll(t.Context(), time.Now()); err == nil {
					t.Error("ReleaseAll() = nil after a restart, want the runner still known")
				}
				if err := still.Release(t.Context(), id); err == nil || !exists(filepath.Join(dir, "draft.md")) {
					t.Fatalf("Release() = %v after a restart, want the folder left under its runner", err)
				}
			}

			stopped = true
			next := restarted()
			if err := next.ReleaseAll(t.Context(), time.Now()); err != nil {
				t.Fatalf("the next start failed: %v", err)
			}
			if test.kind == "chat" {
				if got := b.entries(); len(got) != 1 || got[0].Runner != nil {
					t.Errorf("ledger = %+v, want the stopped runner dropped", got)
				}
				if err := next.Release(t.Context(), id); err != nil {
					t.Fatalf("Release() failed: %v", err)
				}
			}
			if got := test.later(b, id); got != "only copy" {
				t.Errorf("draft.md = %q once the runner has ended, want it saved", got)
			}
			if exists(dir) {
				t.Errorf("the folder %s is still there", dir)
			}
		})
	}
}

func TestAMissionRunningAtTheUpgradeIsResumableAndEndsWhenTakenUpAgain(t *testing.T) {
	b := newUpgradeBench(t)
	id := b.server.QueueMission("Run the epic.", epicMission(1))
	b.server.HoldSession(id, "session-old")
	assigned, err := b.link.ClaimTask(t.Context(), id)
	if err != nil {
		t.Fatal(err)
	}
	old := b.repos.workspaces(gitHubURL)
	dir, err := old.Prepare(t.Context(), assigned)
	if err != nil {
		t.Fatal(err)
	}
	if err := old.Remember(t.Context(), id, tasks.Session{ClaimID: assigned.Payload.ClaimID, SessionID: "session-old", State: "running", At: time.Now()}); err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(dir, "draft.md"), "only copy")
	forgetContainers(t, b.repos.root)

	b.start()
	waitFor(t, "the mission to be reported resumable", func() bool { return slices.Contains(updateStates(b.bench), "resumable") })
	if results := b.server.TaskResults(); len(results) != 0 {
		t.Fatalf("Dash took %d results, want none before the mission is taken up again", len(results))
	}
	if !exists(filepath.Join(dir, "draft.md")) {
		t.Fatal("the mission's folder is gone before it is taken up again")
	}
	b.server.ResumeChat(id)

	if message := b.wantFailed(id, "host_chat_ended"); !strings.Contains(message, "on the branch dash-task/"+id) {
		t.Errorf("message = %q, want it to name the branch", message)
	}
}

func TestARunnerStoppedByALaterTryIsDroppedFromTheLedger(t *testing.T) {
	r := newRepos(t)
	r.record("session-1", "owner/repo", r.clone)
	w := r.workspaces(gitHubURL)
	if _, err := w.Prepare(t.Context(), chatAssignment("task-1")); err != nil {
		t.Fatal(err)
	}
	runner := tasks.RunnerProcess{PID: 1 << 30, Group: 1 << 30, Started: "never-started"}
	if err := w.Started(t.Context(), "task-1", runner); err != nil {
		t.Fatal(err)
	}
	stopped := false
	w.StopRunnersWith(func(context.Context, tasks.RunnerProcess, time.Duration) error {
		if stopped {
			return nil
		}
		return errors.New("operation not permitted")
	})
	if err := w.ReleaseAll(t.Context(), time.Now()); err == nil {
		t.Fatal("ReleaseAll() = nil, want the runner not stopped")
	}
	if err := w.Remember(t.Context(), "task-1", tasks.Session{State: "resumable"}); err != nil {
		t.Fatal(err)
	}
	if got := ledgerEntries(t, r.root); len(got) != 1 || got[0].Runner == nil || *got[0].Runner != runner {
		t.Fatalf("ledger = %+v, want the runner still in it", got)
	}

	stopped = true
	if err := w.Shelve(t.Context(), "task-1"); err != nil {
		t.Fatalf("Shelve() failed: %v", err)
	}
	if got := ledgerEntries(t, r.root); len(got) != 1 || got[0].Runner != nil {
		t.Errorf("ledger = %+v, want the stopped runner dropped", got)
	}
}

// TestAResearchTaskOfThisVersionIsToldItsBranchAfterTwoRestarts covers a
// worktree on this machine that no earlier version made, held by a daemon that
// died, whose result Dash takes only from the second daemon after it.
func TestAResearchTaskOfThisVersionIsToldItsBranchAfterTwoRestarts(t *testing.T) {
	b := newUpgradeBench(t)
	id, dir := b.hold("research", "owner/repo")
	ledger := &tasks.Ledger{Path: filepath.Join(b.repos.root, "ledger.json")}
	if _, err := ledger.Change(id, func(entry *tasks.LedgerEntry) { entry.Earlier = false }); err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(dir, "draft.md"), "only copy")
	b.lifeDashHearsNothingOf()

	b.start()
	message := b.wantFailed(id, "daemon_restarted")

	if said := "on the branch dash-task/" + id + " of the clone at " + b.repos.clone; !strings.Contains(message, said) {
		t.Errorf("message = %q, want it to say %q", message, said)
	}
	b.wantForgotten()
}

func TestEverySavedBranchIsNamed(t *testing.T) {
	b := newUpgradeBench(t)
	id, dir := b.hold("chat", "owner/repo")
	inner := filepath.Join(dir, "inner")
	git(t, dir, "worktree", "add", "-b", "inner", inner)
	writeFile(t, filepath.Join(inner, "inner.txt"), "only copy")
	writeFile(t, filepath.Join(dir, "draft.md"), "only copy")

	b.start()
	message := b.wantFailed(id, "host_chat_ended")

	branches := strings.Fields(git(t, b.repos.clone, "for-each-ref", "--format=%(refname:short)", "refs/heads/dash-task"))
	if len(branches) < 2 {
		t.Fatalf("saved branches = %q, want more than one", branches)
	}
	if said := "on these branches of the clone at " + b.repos.clone + ": " + strings.Join(branches, ", ") + "."; !strings.Contains(message, said) {
		t.Errorf("message = %q, want it to say %q", message, said)
	}
}

func TestWorkThatCannotBeSavedFromAFolderThatIsGoneIsNotSaidToBeOnABranch(t *testing.T) {
	cases := []struct{ kind, code string }{{"research", "daemon_restarted"}, {"chat", "host_chat_ended"}}
	for _, test := range cases {
		t.Run(test.kind, func(t *testing.T) {
			b := newUpgradeBench(t)
			id, dir := b.hold(test.kind, "owner/repo")
			(&chatFixture{t: t, repos: b.repos}).commit(dir, "made.txt", "made")
			git(t, b.repos.clone, "checkout", "-b", "dash-task/"+id)
			if err := os.RemoveAll(dir); err != nil {
				t.Fatal(err)
			}

			b.start()
			message := b.wantFailed(id, test.code)

			said := "Its work could not be saved, and its folder is gone. Any commits it made may still be in the clone at " + b.repos.clone + "."
			if !strings.Contains(message, said) || strings.Contains(message, "on the branch") {
				t.Errorf("message = %q, want it to say %q and name no branch", message, said)
			}
		})
	}
}

func TestAnEndedChatIsToldTheSameUntilDashTakesTheResult(t *testing.T) {
	b := newUpgradeBench(t)
	id, dir := b.hold("chat", "owner/repo")
	git(t, dir, "checkout", "-b", "findings")
	(&chatFixture{t: t, repos: b.repos}).commit(dir, "made.txt", "made")
	writeFile(t, filepath.Join(dir, "draft.md"), "only copy")
	b.lifeDashHearsNothingOf()
	if got := b.entries(); len(got) != 1 || got[0].Ended == nil || got[0].Ended.Reported {
		t.Fatalf("ledger = %+v, want the ended chat kept, its result not taken", got)
	}

	b.start()
	waitFor(t, "the chat to be reported resumable", func() bool { return slices.Contains(updateStates(b.bench), "resumable") })
	b.server.ResumeChat(id)

	if message := b.wantFailed(id, "host_chat_ended"); !strings.Contains(message, "on the branch findings of") {
		t.Errorf("message = %q, want it to say what the first did", message)
	}
}

func TestAResearchFolderThatCouldNotBeSavedIsKeptThoughItsCloneGoes(t *testing.T) {
	cases := []struct {
		name  string
		first func(t *testing.T, w *tasks.GitWorkspaces, task standards.TaskAssignedV1)
	}{
		{"noted as a daemon starts", func(t *testing.T, w *tasks.GitWorkspaces, _ standards.TaskAssignedV1) {
			if err := w.ReleaseAll(t.Context(), time.Now()); err == nil {
				t.Fatal("ReleaseAll() = nil, want the save to fail")
			}
		}},
		{"noted as the task is claimed", func(t *testing.T, w *tasks.GitWorkspaces, task standards.TaskAssignedV1) {
			if work, err := w.EndHostWork(t.Context(), task, false); err != nil || work == nil || work.Folder == "" {
				t.Fatalf("EndHostWork() = %+v, %v, want the folder kept", work, err)
			}
		}},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			r := newRepos(t)
			r.record("session-1", "owner/repo", r.clone)
			w := r.workspaces(gitHubURL)
			task := assignment("task-1", ptr("owner/repo"))
			dir, err := w.Prepare(t.Context(), task)
			if err != nil {
				t.Fatal(err)
			}
			writeFile(t, filepath.Join(dir, "draft.md"), "only copy")
			git(t, r.clone, "checkout", "-b", "dash-task/task-1")

			test.first(t, w, task)
			if err := os.Rename(r.clone, r.clone+".away"); err != nil {
				t.Fatal(err)
			}
			err = r.workspaces(gitHubURL).ReleaseAll(t.Context(), time.Now())

			if !exists(filepath.Join(dir, "draft.md")) {
				t.Errorf("ReleaseAll() = %v and the only copy is gone", err)
			}
		})
	}
}
