package tasks_test

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// stateRoots is the state folders the task's run was given.
func (b *bench) stateRoots(taskID string) runstate.State {
	b.t.Helper()

	state, held, err := b.supervisor.States.State(taskID)
	if err != nil || !held {
		b.t.Fatalf("State(%q) = %v, %v; want the run's state", taskID, held, err)
	}
	return state
}

func (b *bench) waitForEndedState(taskID string) {
	b.t.Helper()

	waitFor(b.t, "the run's state to be ended", func() bool {
		state, held, err := b.supervisor.States.State(taskID)
		return err == nil && held && state.Ended()
	})
}

func TestSupervisorGivesEachRunPrivateStateRootsOutsideTheBenchWideOnes(t *testing.T) {
	b := newBench(t, "done-when-released")
	b.server.SetCapacity(2)
	first := b.server.QueueTask("one")
	second := b.server.QueueTask("two")
	b.start()

	b.file("env-" + first + ".json")
	b.file("env-" + second + ".json")
	roots := []runstate.State{b.stateRoots(first), b.stateRoots(second)}

	seen := map[string]bool{}
	for _, state := range roots {
		for _, root := range []string{state.MailboxRoot(), state.HooksRoot()} {
			if info, err := os.Stat(root); err != nil || info.Mode().Perm() != 0o700 {
				t.Errorf("stat %s = %v, %v; want a 0700 folder", root, info, err)
			}
			if relative, err := filepath.Rel(b.agentic, root); err == nil && filepath.IsLocal(relative) {
				t.Errorf("root %s is inside the bench-wide mailbox root %s", root, b.agentic)
			}
			if seen[root] {
				t.Errorf("root %s was given to two runs", root)
			}
			seen[root] = true
		}
	}
}

func TestSupervisorMarksARunsHooksStateAsServedByTheDaemon(t *testing.T) {
	b := newBench(t, "done")
	taskID := b.server.QueueTask("marked")
	b.start()
	b.waitForResult()

	raw, err := os.ReadFile(filepath.Join(b.stateRoots(taskID).HooksRoot(), "bench-daemon.json"))
	if want := `{"serviceUnit":"/"}`; err != nil || string(raw) != want {
		t.Errorf("marker = %q, %v; want %s", raw, err, want)
	}
}

func TestSupervisorEndsARunsStateHoweverTheTaskEnds(t *testing.T) {
	tests := []struct {
		name      string
		behaviour string
		stop      func(b *bench, taskID string)
	}{
		{"done", "done", nil},
		{"failed", "failed", nil},
		{"cancelled", "wait-for-cancel", func(b *bench, taskID string) { b.server.RequestTaskCancel(taskID) }},
		{"past its time limit", "timed-out", nil},
		{"lease lost", "wait-for-cancel", func(b *bench, taskID string) { b.server.ExpireTaskLease(taskID) }},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			b := newBench(t, test.behaviour)
			taskID := b.server.QueueTask("an ending")
			b.start()
			if test.stop != nil {
				b.file("start-" + taskID + ".json")
				test.stop(b, taskID)
			}

			b.waitForEndedState(taskID)
		})
	}
}

func TestSupervisorKeepsTheStateOfAResumableChatForItsNextLife(t *testing.T) {
	b := newBench(t, "idle-lives")
	chat := b.server.QueueChat("Hello?")
	b.start()

	waitFor(t, "the chat to be resumable", func() bool { return b.server.IsResumable(chat) })
	first := b.stateRoots(chat)
	if first.Ended() || !first.Holds("session-1") {
		t.Errorf("state = %+v, want it going on and holding session-1", first)
	}
	if err := os.WriteFile(filepath.Join(first.MailboxRoot(), "kept"), nil, 0o600); err != nil {
		t.Fatal(err)
	}

	b.server.ResumeChat(chat)
	waitFor(t, "the second life", func() bool { return b.runner.started() == 2 })
	if got := b.stateRoots(chat); got.MailboxRoot() != first.MailboxRoot() {
		t.Errorf("resumed on %s, want %s", got.MailboxRoot(), first.MailboxRoot())
	}
	if _, err := os.Stat(filepath.Join(first.MailboxRoot(), "kept")); err != nil {
		t.Errorf("the chat's mailbox was not kept: %v", err)
	}
}

func TestSupervisorFailsARunItCannotGiveStateRootsOfItsOwn(t *testing.T) {
	b := newBench(t, "done")
	b.supervisor.States = &runstate.Store{Dir: filepath.Join(b.agentic, "runs"), Shared: []string{b.agentic}}
	b.server.QueueTask("nowhere to run")
	b.start()

	got := b.waitForResult().Payload
	if got.Outcome != standards.TaskResultV1PayloadOutcomeFailed || got.Failure == nil || got.Failure.Code != "runner_error" {
		t.Errorf("result = %q %+v, want failed runner_error", got.Outcome, got.Failure)
	}
	if started := b.runner.started(); started != 0 {
		t.Errorf("started %d runners, want none on the bench-wide roots", started)
	}
}

func TestSupervisorEndsTheStateAKilledDaemonLeft(t *testing.T) {
	b := newBench(t, "done")
	if _, err := b.supervisor.States.Open("left-behind"); err != nil {
		t.Fatal(err)
	}
	b.start()

	b.waitForEndedState("left-behind")
}

func TestSupervisorKeepsAChatAnEarlierVersionStartedOnTheBenchWideRoots(t *testing.T) {
	b := newBench(t, "idle-lives")
	states := b.supervisor.States
	chat := b.server.QueueChat("Hello?")
	stop := b.start()
	waitFor(t, "the chat to be resumable", func() bool { return b.server.IsResumable(chat) })
	stop()
	if err := states.End(chat); err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(states.Dir); err != nil && !errors.Is(err, fs.ErrNotExist) {
		t.Fatal(err)
	}

	b.server.ResumeChat(chat)
	b.start()
	waitFor(t, "the second life", func() bool { return b.runner.started() == 2 })
	waitFor(t, "the chat to say which roots it keeps", func() bool {
		return strings.Contains(b.output.String(), "keeps the bench-wide state folders")
	})

	if _, held, err := states.State(chat); err != nil || held {
		t.Errorf("State() = %v, %v; want none made for the chat", held, err)
	}
	waitFor(t, "the bench-wide roots in the runner's environment", func() bool {
		return strings.Contains(b.file("env-"+chat+".json"), `"AGENTIC_STATE_DIR":"`+b.agentic+`"`)
	})
}
