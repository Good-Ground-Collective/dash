package command_test

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/missions"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const artifactContent = "# plan"

// writingScript is a runner whose session asks a question, publishes an
// artifact, notes a decision and sends a heartbeat, then waits for the test.
// Each run's ids end in the number of its task.
const writingScript = `read -r start
` + readyLine + `
n=${DASH_TASK_ID##*-}
session="s-$DASH_TASK_ID"
box="$AGENTIC_STATE_DIR/$session"
mkdir -p "$box/outbox" "$box/artifacts" "$DASH_STATE_DIR/outbox"
printf '%s' '# plan' > "$box/artifacts/CONTENT_HASH"
put() { printf '%s' "$2" > "$box/outbox/.$1" && mv "$box/outbox/.$1" "$box/outbox/$1.json"; }
put artifact '{"schemaVersion":"1.0","kind":"agent.artifact","id":"a0000000-0000-4000-8000-00000000000'$n'","emittedAt":"2026-12-04T10:00:00Z","payload":{"artifactId":"b0000000-0000-4000-8000-00000000000'$n'","version":1,"sessionId":"'$session'","kind":"markdown","title":"Plan","widths":["wide"],"variants":[{"key":"v","label":"V","content":{"sha256":"CONTENT_HASH","mediaType":"text/markdown","bytes":6}}]}}'
put question '{"schemaVersion":"1.0","kind":"agent.question","id":"c0000000-0000-4000-8000-00000000000'$n'","emittedAt":"2026-12-04T10:00:00Z","payload":{"sessionId":"'$session'"}}'
put note '{"schemaVersion":"1.0","kind":"mission.decision","id":"d0000000-0000-4000-8000-00000000000'$n'","emittedAt":"2026-12-04T10:00:00Z","payload":{"sessionId":"'$session'"}}'
printf '{"schemaVersion":"1.0","kind":"agent.heartbeat","id":"%s-1","emittedAt":"2026-12-04T10:00:00Z","payload":{"sessionId":"%s","seq":1,"harness":"claude-code","status":"working"}}\n' "$session" "$session" > "$DASH_STATE_DIR/outbox/$session.jsonl"
echo '{"type":"session","sessionId":"'$session'","model":"m","pluginErrors":[]}'
echo '{"type":"text","text":"Written."}'
printf '%s\n%s\n' "$AGENTIC_STATE_DIR" "$DASH_STATE_DIR" > "$MARKER/roots-$DASH_TASK_ID"
while [ ! -e "$MARKER/finish" ]; do sleep 0.02; done
echo '{"type":"result","outcome":"done","answer":"ok","errors":[],"durationMs":1}'
`

func contentHash() string {
	digest := sha256.Sum256([]byte(artifactContent))
	return hex.EncodeToString(digest[:])
}

// runBench is a served bench that runs tasks with the script, with the mailbox
// and the polls quick.
type runBench struct {
	servedBench
	where    taskBench
	template *tasks.Supervisor
	// said is the daemon's output, which can be read while it serves.
	said *lockedBuffer
}

func newRunBench(t *testing.T, script string) *runBench {
	t.Helper()

	s := serveBench(t, dashtest.Options{})
	s.daemon.MailboxRoot = filepath.Join(s.dir, "agentic")
	s.daemon.MailboxTiming = mailbox.Timing{BusyPoll: 5 * time.Millisecond, IdlePoll: 5 * time.Millisecond, PresencePoll: 5 * time.Millisecond}
	s.daemon.Timing.MinBackoff, s.daemon.Timing.MaxBackoff = 5*time.Millisecond, 20*time.Millisecond
	s.daemon.RunPoll = 5 * time.Millisecond
	said := &lockedBuffer{}
	s.daemon.Out = said

	template, where := newTaskBench(t, strings.ReplaceAll(script, "CONTENT_HASH", contentHash()))
	template.Env = fixedEnvironment{agenticStateDir: s.daemon.MailboxRoot}
	t.Cleanup(func() { restoreListing(t, s.daemon.MailboxRoot) })
	s.daemon.Tasks = template
	return &runBench{servedBench: s, where: where, template: template, said: said}
}

// roots waits for the run to have written its envelopes and answers the roots
// its environment named.
func (b *runBench) roots(t *testing.T, taskID string) (mailboxRoot, hooksRoot string) {
	t.Helper()

	var lines []string
	waitFor(t, "the roots of "+taskID, func() bool {
		content, err := os.ReadFile(filepath.Join(b.where.marker, "roots-"+taskID))
		lines = strings.Split(string(content), "\n")
		return err == nil && len(lines) == 3
	})
	return lines[0], lines[1]
}

func (b *runBench) finish(t *testing.T) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(b.where.marker, "finish"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
}

func (b *runBench) stateRemoved(t *testing.T, taskID string) {
	t.Helper()
	waitFor(t, "the state of "+taskID+" to be removed", func() bool {
		_, held, err := b.template.States.State(taskID)
		_, statErr := os.Stat(filepath.Join(b.template.States.Dir, taskID))
		return err == nil && !held && os.IsNotExist(statErr)
	})
}

func answerFor(number int, session string) (questionID, envelope string) {
	questionID = fmt.Sprintf("c0000000-0000-4000-8000-00000000000%d", number)
	return questionID, fmt.Sprintf(
		`{"schemaVersion":"1.0","kind":"agent.answer","id":"9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6%d","emittedAt":"2026-12-04T10:00:00Z","payload":{"questionId":%q,"sessionId":%q,"outcome":"answered","answeredIn":"dash","answers":[{"question":"Ship it?","selected":["Yes"]}]}}`,
		number, questionID, session)
}

func stopFor(number int, session string) (stopID, envelope string) {
	stopID = fmt.Sprintf("e0000000-0000-4000-8000-00000000000%d", number)
	return stopID, fmt.Sprintf(
		`{"schemaVersion":"1.0","kind":"agent.stop","id":%q,"emittedAt":"2026-12-05T10:00:00.000Z","payload":{"sessionId":%q,"reason":"Wrong branch"}}`,
		stopID, session)
}

// queueFor has Dash hold an answer, an artifact status, a comment and a stop
// for the session, and answers the files they are written as.
func (b *runBench) queueFor(number int, session string) []string {
	artifactID := fmt.Sprintf("b0000000-0000-4000-8000-00000000000%d", number)
	statusID := fmt.Sprintf("f0000000-0000-4000-8000-00000000000%d", number)
	commentID := fmt.Sprintf("f1000000-0000-4000-8000-00000000000%d", number)

	questionID, answer := answerFor(number, session)
	b.server.QueueAnswer(answer)
	b.server.QueueInboxItem(session, artifactID+".v1.status.json", fmt.Sprintf(
		`{"schemaVersion":"1.0","kind":"artifact.status","id":%q,"emittedAt":"2026-12-04T10:00:00Z","payload":{"artifactId":%q,"artifactVersion":1,"sessionId":%q,"state":"accepted","problems":[]}}`,
		statusID, artifactID, session))
	b.server.QueueInboxItem(session, commentID+".comment.json", fmt.Sprintf(
		`{"schemaVersion":"1.0","kind":"artifact.comment","id":%q,"emittedAt":"2026-12-04T10:00:00Z","payload":{"artifactId":%q,"artifactVersion":1,"sessionId":%q,"author":{"displayName":"Sam"},"body":"Narrower."}}`,
		commentID, artifactID, session))
	stopID, stop := stopFor(number, session)
	b.server.QueueStop(stop)

	return []string{questionID + ".answer.json", artifactID + ".v1.status.json", commentID + ".comment.json", stopID + ".stop.json"}
}

func inbox(t *testing.T, root, session string) []string {
	t.Helper()
	entries, err := os.ReadDir(filepath.Join(root, session, "inbox"))
	if err != nil && !os.IsNotExist(err) {
		t.Fatal(err)
	}
	var names []string
	for _, entry := range entries {
		if !strings.HasPrefix(entry.Name(), ".") {
			names = append(names, entry.Name())
		}
	}
	return names
}

func TestServeCarriesTwoRunsAndAnInteractiveSessionEachToAndFromItsOwnMailbox(t *testing.T) {
	b := newRunBench(t, writingScript)
	b.server.SetCapacity(2)
	b.server.SetPresence(true, nil)
	first := b.server.QueueTask("one")
	second := b.server.QueueChat("two")
	interactive := filepath.Join(b.daemon.MailboxRoot, "s-owner")
	b.writeQuestion(t, "s-owner", "c0000000-0000-4000-8000-000000000009")
	b.appendHeartbeats(t, "s-owner", 1, 1)

	b.start(t)
	firstMailbox, firstHooks := b.roots(t, first)
	secondMailbox, secondHooks := b.roots(t, second)

	waitFor(t, "every envelope", func() bool { return len(b.server.MailboxEnvelopes()) == 7 })
	waitFor(t, "every heartbeat", func() bool { return len(b.server.Heartbeats()) == 3 })
	waitFor(t, "the artifact content", func() bool { return len(b.server.ArtifactUploads()) > 0 })
	waitFor(t, "the chat's text", func() bool { return len(b.server.ChatTranscript(second)) == 1 })
	roots := []struct {
		session, mailboxRoot string
		number               int
	}{
		{"s-" + first, firstMailbox, int(first[len(first)-1] - '0')},
		{"s-" + second, secondMailbox, int(second[len(second)-1] - '0')},
		{"s-owner", b.daemon.MailboxRoot, 9},
	}
	want := map[string][]string{}
	for _, root := range roots {
		want[root.session] = b.queueFor(root.number, root.session)
		slices.Sort(want[root.session])
	}
	waitFor(t, "every inbox", func() bool {
		return !slices.ContainsFunc([]int{0, 1, 2}, func(i int) bool { return len(inbox(t, roots[i].mailboxRoot, roots[i].session)) != 4 })
	})
	waitFor(t, "the presence of the owner in each run", func() bool {
		return !slices.ContainsFunc([]string{firstHooks, secondHooks}, func(root string) bool {
			content, err := os.ReadFile(filepath.Join(root, "away.json"))
			return err != nil || !strings.Contains(string(content), `"away":true`)
		})
	})

	for _, root := range roots {
		if diff := cmp.Diff(want[root.session], inbox(t, root.mailboxRoot, root.session)); diff != "" {
			t.Errorf("inbox of %s (-want +got):\n%s", root.session, diff)
		}
		for _, other := range roots {
			if other.session == root.session {
				continue
			}
			if _, err := os.Stat(filepath.Join(root.mailboxRoot, other.session)); !os.IsNotExist(err) {
				t.Errorf("the mailbox of %s holds %s: %v", root.session, other.session, err)
			}
		}
	}
	for _, hooks := range []string{firstHooks, secondHooks} {
		if _, err := os.Stat(filepath.Join(hooks, "relay.pid")); !os.IsNotExist(err) {
			t.Errorf("relay.pid in %s: %v; want no sender claimed for a run", hooks, err)
		}
	}
	if _, err := os.Stat(filepath.Join(interactive, "inbox")); err != nil {
		t.Error(err)
	}

	if _, err := os.Stat(filepath.Join(firstMailbox, "readers.d", "bench-daemon.json")); err != nil {
		t.Errorf("the run's mailbox has no reader lease: %v", err)
	}

	b.finish(t)
	b.stateRemoved(t, first)
	waitFor(t, "the folder to be deleted", func() bool { return len(b.setAside(t)) == 0 })
	b.stop()
	if got := len(b.server.Heartbeats()); got != 3 {
		t.Errorf("Dash stored %d heartbeats, want each sent once", got)
	}
}

func TestServeKeepsAnEndedRunsFilesUntilTheyAreDeliveredAcrossARestart(t *testing.T) {
	b := newRunBench(t, writingScript)
	b.server.SetMailboxOutage(true)
	b.server.SetOutage(true)
	taskID := b.server.QueueTask("offline")
	b.finish(t)

	b.start(t)
	mailboxRoot, hooksRoot := b.roots(t, taskID)
	waitFor(t, "the daemon to decide about the ended run's folders", func() bool {
		_, held, err := b.template.States.State(taskID)
		return strings.Contains(b.said.String(), "keeping the state folders of task "+taskID) || (err == nil && !held)
	})
	if _, held, err := b.template.States.State(taskID); err != nil || !held {
		t.Fatalf("the ended run is held = %v, %v; want it kept while its files wait", held, err)
	}
	b.stop()
	for _, path := range []string{
		filepath.Join(mailboxRoot, "s-"+taskID, "outbox", "question.json"),
		filepath.Join(hooksRoot, "outbox", "s-"+taskID+".jsonl"),
	} {
		if _, err := os.Stat(path); err != nil {
			t.Fatalf("an undelivered file is gone: %v", err)
		}
	}

	b.server.SetMailboxOutage(false)
	b.server.SetOutage(false)
	b.template.States = &runstate.Store{Dir: b.template.States.Dir}
	b.start(t)

	b.stateRemoved(t, taskID)
	waitFor(t, "the folder to be deleted", func() bool { return len(b.setAside(t)) == 0 })
	b.stop()
	if got := len(b.server.MailboxQuestions()); got != 1 {
		t.Errorf("Dash stored %d questions, want the run's one", got)
	}
	if got := len(b.server.Heartbeats()); got != 1 {
		t.Errorf("Dash stored %d heartbeats, want the run's one", got)
	}
}

// reportingScript is a runner whose session files one report and ends.
const reportingScript = `read -r start
` + readyLine + `
session="s-$DASH_TASK_ID"
box="$AGENTIC_STATE_DIR/$session"
mkdir -p "$box/outbox"
printf '{"schemaVersion":"1.0","kind":"agent.report","id":"a1000000-0000-4000-8000-000000000001","payload":{"sessionId":"%s","taskId":"%s"}}' "$session" "$DASH_TASK_ID" > "$box/outbox/report.json"
echo '{"type":"session","sessionId":"'$session'","model":"m","pluginErrors":[]}'
printf '%s\n%s\n' "$AGENTIC_STATE_DIR" "$DASH_STATE_DIR" > "$MARKER/roots-$DASH_TASK_ID"
echo '{"type":"result","outcome":"done","answer":"ok","errors":[],"durationMs":1}'
`

func TestServeDeliversAReportStillWaitingWhenItsContainerRunEnded(t *testing.T) {
	b := newRunBench(t, reportingScript)
	b.server.SetMailboxOutage(true)
	taskID := b.server.QueueTask("report")
	b.boxedRun(t, taskID)

	b.start(t)
	mailboxRoot, _ := b.roots(t, taskID)
	waitFor(t, "the result", func() bool { return len(b.server.TaskResults()) == 1 })
	b.morePolls(t)
	report := filepath.Join(mailboxRoot, "s-"+taskID, "outbox", "report.json")
	if _, err := os.Stat(report); err != nil {
		t.Fatalf("the undelivered report is gone: %v", err)
	}

	if err := b.template.States.End(taskID); err != nil {
		t.Fatal(err)
	}
	b.server.SetMailboxOutage(false)

	b.stateRemoved(t, taskID)
	b.stop()
	if diff := cmp.Diff([]string{"a1000000-0000-4000-8000-000000000001"}, sentIDs(t, b.server.MailboxEnvelopes())); diff != "" {
		t.Errorf("envelopes sent (-want +got):\n%s", diff)
	}
}

func TestServeDealsWithWhatArrivesAfterARunHasEnded(t *testing.T) {
	b := newRunBench(t, writingScript)
	taskID := b.server.QueueTask("quick")
	b.finish(t)
	b.start(t)
	b.roots(t, taskID)
	b.stateRemoved(t, taskID)
	waitFor(t, "the folder to be deleted", func() bool { return len(b.setAside(t)) == 0 })

	lateID, late := answerFor(1, "s-"+taskID)
	b.server.QueueAnswer(late)
	endedStop, stop := stopFor(1, "s-"+taskID)
	b.server.QueueStop(stop)
	_, unknown := stopFor(2, "s-nobody")
	b.server.QueueStop(unknown)
	commentID := "f1000000-0000-4000-8000-000000000001"
	b.server.QueueInboxItem("s-"+taskID, commentID+".comment.json", fmt.Sprintf(
		`{"schemaVersion":"1.0","kind":"artifact.comment","id":%q,"emittedAt":"2026-12-04T10:00:00Z","payload":{"artifactId":"b0000000-0000-4000-8000-000000000001","artifactVersion":1,"sessionId":%q,"author":{"displayName":"Sam"},"body":"Late."}}`,
		commentID, "s-"+taskID))
	unmatchedID, unmatched := answerFor(4, "s-nobody")
	b.server.QueueAnswer(unmatched)
	_, answer := answerFor(3, "s-owner")
	if err := os.MkdirAll(filepath.Join(b.daemon.MailboxRoot, "s-owner"), 0o755); err != nil {
		t.Fatal(err)
	}
	b.server.QueueAnswer(answer)

	waitFor(t, "the late answer, comment and stop to be acknowledged", func() bool {
		acknowledged := slices.Concat(b.server.AcknowledgedAnswers()...)
		return slices.Contains(acknowledged, lateID) && slices.Contains(acknowledged, commentID) &&
			slices.Contains(acknowledged, unmatchedID) &&
			slices.Contains(slices.Concat(b.server.AcknowledgedStops()...), endedStop)
	})
	waitFor(t, "the interactive session's answer", func() bool { return len(inbox(t, b.daemon.MailboxRoot, "s-owner")) == 1 })
	fetched := b.server.StopFetches()
	waitFor(t, "another poll", func() bool { return b.server.StopFetches() > fetched+1 })
	b.stop()

	if diff := cmp.Diff([][]string{{endedStop}}, b.server.AcknowledgedStops()); diff != "" {
		t.Errorf("acknowledged stops (-want +got):\n%s", diff)
	}
}

// missionScript is a mission runner that waits for the copy of the mission's
// notes to appear in its own hooks state.
const missionScript = `read -r start
` + readyLine + `
session="s-$DASH_TASK_ID"
mkdir -p "$DASH_STATE_DIR/outbox" "$DASH_STATE_DIR/missions"
echo '{"sessionId":"'$session'","harness":"claude-code","kind":"epic","id":"352","cwd":"/tmp","repository":"acme/widgets","startedAt":"2026-12-05T10:00:00.000Z"}' > "$DASH_STATE_DIR/missions/$session.json"
printf '{"schemaVersion":"1.0","kind":"agent.heartbeat","id":"%s-1","emittedAt":"%s","payload":{"sessionId":"%s","seq":1,"harness":"claude-code","status":"working"}}\n' "$session" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$session" > "$DASH_STATE_DIR/outbox/$session.jsonl"
echo '{"type":"session","sessionId":"'$session'","model":"m","pluginErrors":[]}'
until ls "$DASH_STATE_DIR"/mission-memory/*.json >/dev/null 2>&1; do sleep 0.02; done
cat "$DASH_STATE_DIR"/mission-memory/*.json > "$MARKER/.memory"
mv "$MARKER/.memory" "$MARKER/memory"
echo '{"type":"result","outcome":"done","answer":"ok","errors":[],"durationMs":1}'
`

func TestServeKeepsAMissionRunsMemoryInItsOwnHooksState(t *testing.T) {
	b := newRunBench(t, missionScript)
	b.daemon.MissionMemory = &missions.MemoryKeeper{Tick: 5 * time.Millisecond}
	b.server.SetMissionMemory("acme/widgets", "epic", "352", widgetsMemory)
	b.server.QueueTask("recall")
	b.start(t)

	var copied struct {
		Memory json.RawMessage `json:"memory"`
	}
	if err := json.Unmarshal([]byte(b.where.read(t, "memory")), &copied); err != nil {
		t.Fatal(err)
	}
	b.stop()

	if string(copied.Memory) != widgetsMemory {
		t.Errorf("the run read %s, want the memory Dash sent", copied.Memory)
	}
}

func TestServeKeepsAChatAnEarlierDaemonStartedWorkingOnTheBenchWideRoots(t *testing.T) {
	b := newRunBench(t, `read -r start
`+readyLine+`
printf '%s\n%s\n' "$AGENTIC_STATE_DIR" "$DASH_STATE_DIR" > "$MARKER/roots-$DASH_TASK_ID"
echo '{"type":"session","sessionId":"s-legacy","model":"m","pluginErrors":[]}'
while [ ! -e "$MARKER/finish" ]; do sleep 0.02; done
`)
	chat := b.server.QueueChat("still here?")
	held := standards.TaskAssignedV1{Payload: standards.TaskAssignedV1Payload{TaskID: chat, Kind: "chat"}}
	if _, err := b.template.Workspaces.Prepare(t.Context(), held); err != nil {
		t.Fatal(err)
	}
	if err := b.template.Workspaces.Remember(t.Context(), chat, tasks.Session{SessionID: "s-legacy", State: "resumable"}); err != nil {
		t.Fatal(err)
	}
	waiting := b.writeQuestion(t, "s-legacy", "c0000000-0000-4000-8000-000000000001")
	want := b.queueFor(1, "s-legacy")
	slices.Sort(want)

	b.start(t)
	mailboxRoot, _ := b.roots(t, chat)
	waitFor(t, "the waiting question to be delivered", deleted(waiting))
	waitFor(t, "the answers and the stop", func() bool { return len(inbox(t, b.daemon.MailboxRoot, "s-legacy")) == 4 })
	b.stop()

	if mailboxRoot != b.daemon.MailboxRoot {
		t.Errorf("the chat resumed on %s, want the bench-wide root", mailboxRoot)
	}
	if diff := cmp.Diff(want, inbox(t, b.daemon.MailboxRoot, "s-legacy")); diff != "" {
		t.Errorf("inbox (-want +got):\n%s", diff)
	}
}

// restoreListing makes the task state folder under root listable again, so the
// temporary folder can be deleted.
func restoreListing(t *testing.T, root string) {
	t.Helper()
	if err := os.Chmod(filepath.Join(root, ".tasks"), 0o700); err != nil && !os.IsNotExist(err) {
		t.Errorf("restore the task state folder: %v", err)
	}
}

func TestServeReportsWhatAWeekOldRunNeverSentBeforeRemovingIt(t *testing.T) {
	b := newRunBench(t, writingScript)
	b.daemon.RunLastTry = shortTry
	b.server.SetMailboxOutage(true)
	b.template.States.Now = func() time.Time { return time.Now().Add(-8 * 24 * time.Hour) }
	taskID := b.server.QueueTask("never sent")
	b.finish(t)

	b.start(t)
	b.roots(t, taskID)
	b.stateRemoved(t, taskID)
	waitFor(t, "the folder to be deleted", func() bool { return len(b.setAside(t)) == 0 })
	b.stop()

	if got := b.said.String(); !strings.Contains(got, "never sent") || !strings.Contains(got, "question.json") {
		t.Errorf("output = %s, want the unsent question named", got)
	}
}
