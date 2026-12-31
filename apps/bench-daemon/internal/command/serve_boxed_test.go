package command_test

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/missions"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// hostileScript is a runner that leaves in its roots what names other sessions,
// links, a FIFO, a file too large to read, names made to forge log lines and
// reports that name another task, beside one envelope, one report and one
// heartbeat of its own.
const hostileScript = `read -r start
` + readyLine + `
session="s-$DASH_TASK_ID"
box="$AGENTIC_STATE_DIR/$session"
mkdir -p "$box/outbox" "$AGENTIC_STATE_DIR/s-victim/outbox" "$AGENTIC_STATE_DIR/s-linked" "$DASH_STATE_DIR/outbox" "$DASH_STATE_DIR/tee"
envelope() { printf '{"schemaVersion":"1.0","kind":"agent.question","id":"d0000000-0000-4000-8000-00000000000%s","payload":{%s}}' "$1" "$2"; }
envelope 1 '"sessionId":"'$session'"' > "$box/outbox/a-own.json"
envelope 2 '"sessionId":"s-victim"' > "$box/outbox/b-theirs.json"
envelope 3 '"sessionId":"s-victim","SessionId":"'$session'"' > "$box/outbox/c-cased.json"
envelope 4 '"sessionId":"'$session'","sessionId":"s-victim"' > "$box/outbox/d-doubled.json"
envelope 5 '"sessionId":"'$session'"' > "$AGENTIC_STATE_DIR/s-victim/outbox/e-folder.json"
envelope 6 '"sessionId":"'$session'"' > "$box/linked"
ln -s ../linked "$box/outbox/f-linked.json"
ln -s "../$session/outbox" "$AGENTIC_STATE_DIR/s-linked/outbox"
mkfifo "$box/outbox/g-fifo.json"
dd if=/dev/zero of="$box/outbox/h-huge.json" bs=1048576 count=5 2>/dev/null
report() { printf '{"schemaVersion":"1.0","kind":"agent.report","id":"e0000000-0000-4000-8000-00000000000%s","payload":{"sessionId":"%s","taskId":%s}}' "$1" "$session" "$2"; }
report 1 '"'$DASH_TASK_ID'"' > "$box/outbox/i-report.json"
report 2 '"task-victim"' > "$box/outbox/j-report-theirs.json"
report 3 null > "$box/outbox/k-report-null.json"
beat() { printf '{"schemaVersion":"1.0","kind":"agent.heartbeat","id":"%s","emittedAt":"2026-12-04T10:00:00Z","payload":{"sessionId":"%s","seq":%s,"harness":"claude-code","status":"working"%s}}\n' "$1" "$2" "$3" "$4"; }
{ beat theirs s-victim 1 ''; beat other-task "$session" 2 ',"taskId":"task-victim"'; beat own "$session" 3 ''; } > "$DASH_STATE_DIR/outbox/$session.jsonl"
beat victims s-victim 1 '' > "$DASH_STATE_DIR/outbox/s-victim.jsonl"
beat odd s-victim 1 '' > "$DASH_STATE_DIR/outbox/$(printf 'odd\nforged line').jsonl"
printf x > "$DASH_STATE_DIR/tee/1.export"
echo $$ > "$DASH_STATE_DIR/tee.pid"
echo '{"type":"session","sessionId":"'$session'","model":"m","pluginErrors":[]}'
while [ ! -e "$MARKER/finish" ]; do sleep 0.02; done
echo '{"type":"result","outcome":"done","answer":"ok","errors":[],"durationMs":1}'
`

func sentIDs(t *testing.T, sent []string) []string {
	t.Helper()
	var ids []string
	for _, envelope := range sent {
		var read struct{ ID string }
		if err := json.Unmarshal([]byte(envelope), &read); err != nil {
			t.Fatal(err)
		}
		ids = append(ids, read.ID)
	}
	slices.Sort(ids)
	return slices.Compact(ids)
}

func (b *runBench) boxedRun(t *testing.T, taskID string, sessions ...string) runstate.State {
	t.Helper()
	state, err := b.template.States.OpenBoxed(taskID)
	if err != nil {
		t.Fatal(err)
	}
	for _, session := range sessions {
		if err := b.template.States.Bind(taskID, session); err != nil {
			t.Fatal(err)
		}
	}
	return state
}

func TestServeSendsOnlyABoxedRunsOwnAndSaysOnceWhatItRefuses(t *testing.T) {
	b := newRunBench(t, hostileScript)
	taskID := b.server.QueueTask("boxed")
	b.boxedRun(t, taskID)

	b.start(t)
	const refusal = "which does not name a session of the boxed run"
	waitFor(t, "the run's own envelopes and heartbeat", func() bool {
		return len(sentIDs(t, b.server.MailboxEnvelopes())) > 1 && len(b.server.Heartbeats()) > 0 && strings.Contains(b.said.String(), refusal)
	})
	b.morePolls(t)
	b.finish(t)
	waitFor(t, "the result", func() bool { return len(b.server.TaskResults()) == 1 })
	b.morePolls(t)
	b.stop()

	if diff := cmp.Diff([]string{"d0000000-0000-4000-8000-000000000001", "e0000000-0000-4000-8000-000000000001"}, sentIDs(t, b.server.MailboxEnvelopes())); diff != "" {
		t.Errorf("envelopes sent (-want +got):\n%s", diff)
	}
	own := dashtest.ReceivedHeartbeat{SessionID: "s-" + taskID, Seq: 3}
	if diff := cmp.Diff([]dashtest.ReceivedHeartbeat{own}, b.server.Heartbeats()); diff != "" {
		t.Errorf("heartbeats sent (-want +got):\n%s", diff)
	}
	said := b.said.String()
	if got := strings.Count(said, refusal); got != 1 {
		t.Errorf("the refusal was said %d times, want once:\n%s", got, said)
	}
	if strings.Contains(said, "\nforged line") {
		t.Errorf("output = %s, want no line a file name forged", said)
	}
}

func TestServeSaysNothingOfItsOwnAndNamesWhatABoxedRunLeavesOfAnothersLater(t *testing.T) {
	cases := []struct {
		name  string
		plant func(state runstate.State) (path, named string)
	}{
		{"a session folder in the mailbox", func(state runstate.State) (string, string) {
			folder := filepath.Join(state.MailboxRoot(), "s-victim")
			return filepath.Join(folder, "outbox", "question.json"), folder
		}},
		{"a heartbeat outbox", func(state runstate.State) (string, string) {
			outbox := filepath.Join(state.HooksRoot(), "outbox", "s-victim.jsonl")
			return outbox, outbox
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newRunBench(t, writingScript)
			taskID := b.server.QueueTask("boxed")
			state := b.boxedRun(t, taskID)
			const refusal = "which does not name a session of the boxed run"

			b.start(t)
			waitFor(t, "the run's own messages and the reader lease", func() bool {
				leases, err := os.ReadDir(standards.ReadersDirectory(state.MailboxRoot()))
				return err == nil && len(leases) > 0 && len(b.server.MailboxEnvelopes()) > 0 && len(b.server.Heartbeats()) > 0
			})
			b.morePolls(t)
			if said := b.said.String(); strings.Contains(said, refusal) {
				t.Errorf("output = %s, want no refusal for a run that left only its own", said)
			}
			path, named := tc.plant(state)
			if err := errors.Join(os.MkdirAll(filepath.Dir(path), 0o700), os.WriteFile(path, []byte(`{"payload":{"sessionId":"s-victim"}}`+"\n"), 0o600)); err != nil {
				t.Fatal(err)
			}

			waitFor(t, "the planted file to be named", func() bool {
				return strings.Contains(b.said.String(), fmt.Sprintf("%q, %s", named, refusal))
			})
			b.finish(t)
			b.stop()
		})
	}
}

func TestServeRemovesAnEndedBoxedRunThatHoldsOnlyWhatItRefuses(t *testing.T) {
	for _, bound := range [][]string{nil, {"s-own"}} {
		t.Run(strings.Join(bound, ""), func(t *testing.T) {
			b := newRunBench(t, writingScript)
			state := b.boxedRun(t, "task-box", bound...)
			plantWaiting(t, state, "s-victim")
			hooks := state.HooksRoot()
			if err := os.WriteFile(filepath.Join(hooks, "tee.pid"), []byte("1"), 0o600); err != nil {
				t.Fatal(err)
			}
			b.endRun(t, "task-box", time.Hour)

			b.start(t)
			b.stateRemoved(t, "task-box")
			b.stop()

			if got := len(b.server.MailboxEnvelopes()) + len(b.server.Heartbeats()); got != 0 {
				t.Errorf("%d messages were sent, want none", got)
			}
		})
	}
}

func TestServeGivesABoxedRunNoAnswerForASessionItIsNotBoundTo(t *testing.T) {
	b := newRunBench(t, writingScript)
	state := b.boxedRun(t, "task-box")
	planted := filepath.Join(state.MailboxRoot(), "s-victim", "inbox")
	if err := os.MkdirAll(planted, 0o700); err != nil {
		t.Fatal(err)
	}
	_, answer := answerFor(1, "s-victim")
	b.server.QueueAnswer(answer)

	b.start(t)
	waitFor(t, "the answer to be settled", func() bool { return len(b.acknowledged()) == 1 })
	b.stop()

	if got := inbox(t, state.MailboxRoot(), "s-victim"); len(got) != 0 {
		t.Errorf("the boxed run was given %v, want nothing", got)
	}
}

func TestServeKeepsABoxedRunTheNotesOfItsAssignedMission(t *testing.T) {
	b := newRunBench(t, writingScript)
	b.daemon.MissionMemory = &missions.MemoryKeeper{Tick: 5 * time.Millisecond}
	b.server.SetMissionMemory("acme/widgets", "epic", "352", widgetsMemory)
	state := b.boxedRun(t, "task-box", "s-own")
	if err := b.template.States.Assign("task-box", &runstate.Mission{Kind: "epic", ID: "352", Repository: "acme/widgets"}); err != nil {
		t.Fatal(err)
	}
	notes := filepath.Join(state.HooksRoot(), "mission-memory")
	forged := filepath.Join(notes, "forged.json")
	outbox := filepath.Join(state.HooksRoot(), "outbox")
	beat := `{"schemaVersion":"1.0","kind":"agent.heartbeat","id":"s-own-1","emittedAt":"` + time.Now().UTC().Format(time.RFC3339) +
		`","payload":{"sessionId":"s-own","seq":1,"harness":"claude-code","status":"working"}}` + "\n"
	if err := errors.Join(
		os.MkdirAll(notes, 0o700), os.WriteFile(forged, []byte("{}"), 0o600),
		os.MkdirAll(outbox, 0o700), os.WriteFile(filepath.Join(outbox, "s-own.jsonl"), []byte(beat), 0o600),
	); err != nil {
		t.Fatal(err)
	}
	key, _ := standards.MissionScopeKeyOf("epic", "352", "acme/widgets")

	b.start(t)
	waitFor(t, "the assigned notes, and no other", func() bool {
		_, assigned := os.Stat(filepath.Join(notes, key.Name()+".json"))
		_, other := os.Stat(forged)
		return assigned == nil && os.IsNotExist(other)
	})
	b.stop()
}
