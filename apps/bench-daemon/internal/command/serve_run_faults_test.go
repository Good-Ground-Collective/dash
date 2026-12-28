package command_test

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
)

func skipIfModesAreIgnored(t *testing.T) {
	t.Helper()
	if os.Geteuid() == 0 {
		t.Skip("root ignores file modes")
	}
}

// lock takes every mode off the folder, and answers a function that gives them
// back, which also runs when the test ends.
func lock(t *testing.T, path string) (unlock func()) {
	t.Helper()
	if err := os.Chmod(path, 0); err != nil {
		t.Fatal(err)
	}
	unlock = func() {
		if err := os.Chmod(path, 0o700); err != nil && !os.IsNotExist(err) {
			t.Errorf("restore %s: %v", path, err)
		}
	}
	t.Cleanup(unlock)
	return unlock
}

// morePolls waits until the daemon has asked for stops a few more times.
func (b *runBench) morePolls(t *testing.T) {
	t.Helper()
	fetched := b.server.StopFetches()
	waitFor(t, "more polls", func() bool { return b.server.StopFetches() > fetched+5 })
}

func (b *runBench) acknowledged() []string {
	return slices.Concat(slices.Concat(b.server.AcknowledgedAnswers()...), slices.Concat(b.server.AcknowledgedStops()...))
}

func TestServeKeepsAnItemForARunItCannotLookIntoAndStillDeliversTheOthers(t *testing.T) {
	skipIfModesAreIgnored(t)
	tests := []struct {
		name   string
		locked func(runstate.State) string
	}{
		{name: "the run's folder", locked: func(s runstate.State) string { return s.Dir }},
		{name: "the run's mailbox", locked: runstate.State.MailboxRoot},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			b := newRunBench(t, writingScript)
			b.server.SetCapacity(2)
			broken := b.server.QueueTask("broken")
			healthy := b.server.QueueTask("healthy")
			if err := os.MkdirAll(filepath.Join(b.daemon.MailboxRoot, "s-owner"), 0o755); err != nil {
				t.Fatal(err)
			}
			b.start(t)
			brokenMailbox, _ := b.roots(t, broken)
			healthyMailbox, _ := b.roots(t, healthy)
			var state runstate.State
			waitFor(t, "both sessions to be bound", func() bool {
				found, bound, err := b.template.States.Holder("s-" + broken)
				state = found
				_, other, otherErr := b.template.States.Holder("s-" + healthy)
				return err == nil && otherErr == nil && bound && other
			})
			unlock := lock(t, test.locked(state))

			want := b.queueFor(1, "s-"+broken)
			b.queueFor(2, "s-"+healthy)
			b.queueFor(9, "s-owner")
			waitFor(t, "the other sessions' items", func() bool {
				return len(inbox(t, healthyMailbox, "s-"+healthy)) == 4 && len(inbox(t, b.daemon.MailboxRoot, "s-owner")) == 4
			})
			b.morePolls(t)
			for _, id := range b.acknowledged() {
				if strings.HasSuffix(id, "1") {
					t.Errorf("acknowledged %s, an item of the run that could not be looked into", id)
				}
			}

			unlock()
			waitFor(t, "the items once the folder can be read", func() bool {
				return len(inbox(t, brokenMailbox, "s-"+broken)) == 4
			})
			b.finish(t)
			b.stop()
			slices.Sort(want)
			if diff := cmp.Diff(want, inbox(t, brokenMailbox, "s-"+broken)); diff != "" {
				t.Errorf("inbox (-want +got):\n%s", diff)
			}
		})
	}
}

// openRun makes the folders of a run, as a daemon that has since gone would
// have left them.
func (b *runBench) openRun(t *testing.T, taskID string) runstate.State {
	t.Helper()
	state, err := b.template.States.Open(taskID)
	if err != nil {
		t.Fatal(err)
	}
	return state
}

func (b *runBench) endRun(t *testing.T, taskID string, ago time.Duration) {
	t.Helper()
	b.template.States.Now = func() time.Time { return time.Now().Add(-ago) }
	if err := b.template.States.End(taskID); err != nil {
		t.Fatal(err)
	}
	b.template.States.Now = nil
}

func TestServeSaysOnceThatARunCannotBeOpenedAndKeepsItForAWeek(t *testing.T) {
	skipIfModesAreIgnored(t)
	b := newRunBench(t, writingScript)
	state := b.openRun(t, "task-locked")
	b.endRun(t, "task-locked", time.Hour)
	lock(t, state.Dir)

	b.start(t)
	const failure = "task task-locked: could not open its state folders"
	waitFor(t, "the daemon to say so", func() bool { return strings.Contains(b.said.String(), failure) })
	b.morePolls(t)
	b.stop()

	if got := strings.Count(b.said.String(), failure); got != 1 {
		t.Errorf("the failure was said %d times, want once:\n%s", got, b.said.String())
	}
	if _, held, err := b.template.States.State("task-locked"); err != nil || !held {
		t.Errorf("held = %v, %v; want the run kept", held, err)
	}
}

func TestServeReportsAndRemovesAWeekOldRunItCannotOpen(t *testing.T) {
	skipIfModesAreIgnored(t)
	b := newRunBench(t, writingScript)
	state := b.openRun(t, "task-locked")
	b.endRun(t, "task-locked", 8*24*time.Hour)
	lock(t, state.Dir)

	b.start(t)
	b.stateRemoved(t, "task-locked")
	waitFor(t, "the folder to be deleted", func() bool { return len(b.setAside(t)) == 0 })
	b.stop()

	if got := b.said.String(); !strings.Contains(got, "task task-locked: removing its state folders") {
		t.Errorf("output = %s, want the removal reported", got)
	}
}

func TestServeSaysItCannotRemoveARunsFoldersAndKeepsItsEntry(t *testing.T) {
	skipIfModesAreIgnored(t)
	for _, locked := range []bool{false, true} {
		t.Run(fmt.Sprintf("unopenable=%v", locked), func(t *testing.T) {
			b := newRunBench(t, writingScript)
			state := b.openRun(t, "task-stuck")
			b.endRun(t, "task-stuck", 8*24*time.Hour)
			if locked {
				lock(t, state.Dir)
			}
			runs := b.template.States.Dir
			if err := os.Chmod(runs, 0o500); err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _ = os.Chmod(runs, 0o700) })

			b.start(t)
			const failure = "remove the state folders of task task-stuck"
			waitFor(t, "the failure to be said", func() bool { return strings.Contains(b.said.String(), failure) })
			b.morePolls(t)
			b.stop()

			if got := strings.Count(b.said.String(), failure); got != 1 {
				t.Errorf("the failure was said %d times, want once:\n%s", got, b.said.String())
			}
			if _, held, err := b.template.States.State("task-stuck"); err != nil || !held {
				t.Errorf("held = %v, %v; want the entry kept", held, err)
			}
		})
	}
}

// linkingScript is a runner that plants links to another session's envelope and
// heartbeats. The envelope link is sent ahead of its own envelope, and the
// heartbeat link is read after its own heartbeats.
const linkingScript = `read -r start
` + readyLine + `
session="s-$DASH_TASK_ID"
box="$AGENTIC_STATE_DIR/$session"
mkdir -p "$box/outbox" "$DASH_STATE_DIR/outbox"
printf '%s' '{"schemaVersion":"1.0","kind":"mission.decision","id":"d0000000-0000-4000-8000-000000000007","payload":{"sessionId":"s-elsewhere"}}' > "$MARKER/theirs.json"
printf '%s\n' '{"schemaVersion":"1.0","kind":"agent.heartbeat","id":"s-elsewhere-1","emittedAt":"2026-12-04T10:00:00Z","payload":{"sessionId":"s-elsewhere","seq":1,"harness":"claude-code","status":"working"}}' > "$MARKER/theirs.jsonl"
ln -s "$MARKER/theirs.json" "$box/outbox/a-theirs.json"
ln -s "$MARKER/theirs.jsonl" "$DASH_STATE_DIR/outbox/z-theirs.jsonl"
printf '%s' '{"schemaVersion":"1.0","kind":"mission.decision","id":"d0000000-0000-4000-8000-000000000001","payload":{"sessionId":"'$session'"}}' > "$box/outbox/.own"
mv "$box/outbox/.own" "$box/outbox/b-own.json"
printf '{"schemaVersion":"1.0","kind":"agent.heartbeat","id":"%s-1","emittedAt":"2026-12-04T10:00:00Z","payload":{"sessionId":"%s","seq":1,"harness":"claude-code","status":"working"}}\n' "$session" "$session" > "$DASH_STATE_DIR/outbox/b-own.jsonl"
echo '{"type":"session","sessionId":"'$session'","model":"m","pluginErrors":[]}'
while [ ! -e "$MARKER/finish" ]; do sleep 0.02; done
echo '{"type":"result","outcome":"done","answer":"ok","errors":[],"durationMs":1}'
`

func TestServeSendsNothingThroughALinkInARunsFolders(t *testing.T) {
	b := newRunBench(t, linkingScript)
	taskID := b.server.QueueTask("links")
	b.start(t)

	linked := func(beat dashtest.ReceivedHeartbeat) bool { return beat.SessionID != "s-"+taskID }
	waitFor(t, "the run's own envelope and the linked outbox to be dealt with", func() bool {
		return strings.Contains(strings.Join(b.server.MailboxEnvelopes(), "\n"), "s-"+taskID) &&
			(strings.Contains(b.said.String(), "session z-theirs") || slices.ContainsFunc(b.server.Heartbeats(), linked))
	})
	b.finish(t)
	b.stop()

	if got := strings.Join(b.server.MailboxEnvelopes(), "\n"); strings.Contains(got, "s-elsewhere") {
		t.Errorf("sent a linked envelope:\n%s", got)
	}
	if slices.ContainsFunc(b.server.Heartbeats(), linked) {
		t.Errorf("sent a linked heartbeat: %v", b.server.Heartbeats())
	}
}

func TestServeSendsWhatADaemonThatStoppedLeftWaitingInARunThatNeverEnded(t *testing.T) {
	b := newRunBench(t, writingScript)
	state := b.openRun(t, "task-crashed")
	if err := b.template.States.Bind("task-crashed", "s-crashed"); err != nil {
		t.Fatal(err)
	}
	question := filepath.Join(state.MailboxRoot(), "s-crashed", "outbox", "question.json")
	beats := filepath.Join(state.HooksRoot(), "outbox", "s-crashed.jsonl")
	for path, content := range map[string]string{
		question: `{"schemaVersion":"1.0","kind":"agent.question","id":"c0000000-0000-4000-8000-000000000001","emittedAt":"2026-12-04T10:00:00Z","payload":{"sessionId":"s-crashed"}}`,
		beats:    `{"schemaVersion":"1.0","kind":"agent.heartbeat","id":"s-crashed-1","emittedAt":"2026-12-04T10:00:00Z","payload":{"sessionId":"s-crashed","seq":1,"harness":"claude-code","status":"working"}}` + "\n",
	} {
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	b.template.States = &runstate.Store{Dir: b.template.States.Dir}
	b.daemon.Tasks = b.template

	b.start(t)
	b.stateRemoved(t, "task-crashed")
	waitFor(t, "the folder to be deleted", func() bool { return len(b.setAside(t)) == 0 })
	b.stop()

	if got := len(b.server.MailboxQuestions()); got != 1 {
		t.Errorf("Dash stored %d questions, want the run's one", got)
	}
	if got := len(b.server.Heartbeats()); got != 1 {
		t.Errorf("Dash stored %d heartbeats, want the run's one", got)
	}
}
