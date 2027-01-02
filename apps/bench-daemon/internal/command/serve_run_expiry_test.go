package command_test

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/filelease"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
)

const lastTry = "trying one last time to send what it left"

// shortTry is the last try of a test in which some of what is left never gets
// through. It is long beside the test bench's polls and waits.
const shortTry = 500 * time.Millisecond

// patientTry is the last try of a test in which all of what is left gets
// through, one batch at a time. It is long beside a stall of a busy machine,
// which would otherwise end the try between two batches.
const patientTry = 2 * time.Second

// anotherSender has a live process that is not the daemon hold the claim to
// send, and answers a function that ends it.
func (b *runBench) anotherSender(t *testing.T) (letGo func()) {
	t.Helper()
	path := b.daemon.HooksState.RelayPID()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	guard := filelease.Lock{Path: path + ".lock"}
	if err := guard.Hold(context.Background(), func() error {
		return os.WriteFile(path, []byte(strconv.Itoa(os.Getppid())), 0o644)
	}); err != nil {
		t.Fatal(err)
	}
	return func() {
		if err := os.Remove(path); err != nil {
			t.Fatal(err)
		}
	}
}

// stoppedSending waits for the daemon to stop asking Dash to take a run's
// mailbox, which it does many times in this while as long as it is the sender,
// and answers when it last did.
func (b *runBench) stoppedSending(t *testing.T) time.Time {
	t.Helper()
	requests, last := b.server.MailboxRequests(), time.Now()
	waitFor(t, "the daemon to notice the other sender", func() bool {
		if now := b.server.MailboxRequests(); now != requests {
			requests, last = now, time.Now()
		}
		return time.Since(last) > 300*time.Millisecond
	})
	return last
}

// oldRun leaves a run that ended that long ago with a question and a heartbeat
// of the session "s-"+taskID unsent.
func (b *runBench) oldRun(t *testing.T, taskID string, ago time.Duration) {
	t.Helper()
	plantWaiting(t, b.openRun(t, taskID), "s-"+taskID)
	b.endRun(t, taskID, ago)
}

func (b *runBench) heldRun(t *testing.T, taskID string) bool {
	t.Helper()
	_, held, err := b.template.States.State(taskID)
	if err != nil {
		t.Fatal(err)
	}
	return held
}

func (b *runBench) wantDelivered(t *testing.T) {
	t.Helper()
	if questions, beats := len(b.server.MailboxQuestions()), len(b.server.Heartbeats()); questions != 1 || beats != 1 {
		t.Errorf("Dash stored %d questions and %d heartbeats, want 1 of each", questions, beats)
	}
	if got := b.said.String(); strings.Contains(got, "never sent") {
		t.Errorf("output = %s, want nothing reported lost", got)
	}
}

func TestServeSendsWhatAWeekOldRunLeftBeforeRemovingIt(t *testing.T) {
	b := newRunBench(t, writingScript)
	b.oldRun(t, "task-old", 8*24*time.Hour)

	b.start(t)
	b.stateRemoved(t, "task-old")
	b.stop()
	b.wantDelivered(t)
}

func TestServeKeepsAWeekOldRunWhileAnotherProcessIsTheSender(t *testing.T) {
	b := newRunBench(t, writingScript)
	b.oldRun(t, "task-old", 8*24*time.Hour)
	b.openRun(t, "task-empty")
	b.endRun(t, "task-empty", 8*24*time.Hour)
	letGo := b.anotherSender(t)

	b.start(t)
	b.stateRemoved(t, "task-empty")
	const keeping = "keeping the state folders of task task-old"
	waitFor(t, "the daemon to say it keeps the run", func() bool { return strings.Contains(b.said.String(), keeping) })
	if !b.heldRun(t, "task-old") || b.server.MailboxRequests() != 0 {
		t.Errorf("held = %v with %d requests, want the run kept and nothing sent", b.heldRun(t, "task-old"), b.server.MailboxRequests())
	}

	letGo()
	b.stateRemoved(t, "task-old")
	b.stop()
	b.wantDelivered(t)
	if got := strings.Count(b.said.String(), keeping); got != 1 {
		t.Errorf("said %d times that the run is kept, want once", got)
	}
}

func TestServeKeepsAnUnsentRunForAWeekAndNoLonger(t *testing.T) {
	b := newRunBench(t, writingScript)
	b.daemon.RunLastTry = shortTry
	b.server.SetMailboxOutage(true)
	b.server.SetOutage(true)
	b.oldRun(t, "task-younger", 7*24*time.Hour-time.Hour)
	b.oldRun(t, "task-older", 7*24*time.Hour+time.Hour)

	b.start(t)
	b.stateRemoved(t, "task-older")
	b.morePolls(t)
	b.stop()

	if !b.heldRun(t, "task-younger") {
		t.Error("the run that ended less than a week ago was removed")
	}
	said := b.said.String()
	for _, name := range []string{"question.json", "s-task-older.jsonl"} {
		if !strings.Contains(said, name) {
			t.Errorf("output = %s, want %s named as never sent", said, name)
		}
	}
	if strings.Contains(said, "task task-younger: removing") {
		t.Errorf("output = %s, want the younger run left alone", said)
	}
}

// slowDash is a Dash that takes in the mailbox envelopes of one session, or
// does not, and never answers for them while slow.
type slowDash struct {
	session string
	stores  bool
	slow    atomic.Bool
}

func (d *slowDash) RoundTrip(r *http.Request) (*http.Response, error) {
	if !d.slow.Load() || r.Body == nil || !strings.Contains(r.URL.Path, "mailbox") {
		return http.DefaultTransport.RoundTrip(r)
	}
	body, err := io.ReadAll(r.Body)
	if err != nil {
		return nil, err
	}
	again := r.Clone(r.Context())
	again.Body = io.NopCloser(bytes.NewReader(body))
	if !bytes.Contains(body, []byte(d.session)) {
		return http.DefaultTransport.RoundTrip(again)
	}
	if d.stores {
		if answer, err := http.DefaultTransport.RoundTrip(again); err == nil {
			_ = answer.Body.Close()
		}
	}
	<-r.Context().Done()
	return nil, r.Context().Err()
}

func (b *runBench) slowFor(session string, stores bool) *slowDash {
	dash := &slowDash{session: session, stores: stores}
	dash.slow.Store(true)
	b.daemon.HTTPClient = &http.Client{Transport: dash}
	return dash
}

func TestServeGivesUpOnADashThatNeverAnswersForAWeekOldRun(t *testing.T) {
	b := newRunBench(t, writingScript)
	b.daemon.RunLastTry = shortTry
	b.slowFor("s-task-old", false)
	b.oldRun(t, "task-old", 8*24*time.Hour)

	b.start(t)
	b.stateRemoved(t, "task-old")
	b.stop()

	if got := len(b.server.Heartbeats()); got != 1 {
		t.Errorf("Dash stored %d heartbeats, want the run's one though its mailbox was stuck", got)
	}
	if got := b.said.String(); !strings.Contains(got, "never sent") || !strings.Contains(got, "question.json") {
		t.Errorf("output = %s, want the unsent question named", got)
	}
}

func TestServeStopsDuringTheLastTryAndLosesNothing(t *testing.T) {
	b := newRunBench(t, writingScript)
	b.daemon.RunLastTry = time.Hour
	dash := b.slowFor("s-task-old", true)
	b.oldRun(t, "task-old", 8*24*time.Hour)
	ownOutbox := filepath.Join(b.daemon.MailboxRoot, "s-owner", "outbox")
	if err := os.MkdirAll(ownOutbox, 0o700); err != nil {
		t.Fatal(err)
	}

	b.start(t)
	waitFor(t, "the last try", func() bool { return strings.Contains(b.said.String(), lastTry) })
	waitFor(t, "Dash to take in the run's question", func() bool { return b.server.MailboxDeliveries() > 0 })

	const ownQuestion = "c0000000-0000-4000-8000-000000000009"
	unfinished := filepath.Join(ownOutbox, ".question")
	if err := os.WriteFile(unfinished, []byte(`{"schemaVersion":"1.0","kind":"agent.question","id":"`+ownQuestion+`","emittedAt":"2026-12-04T10:00:00Z","payload":{"sessionId":"s-owner"}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(unfinished, filepath.Join(ownOutbox, "question.json")); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "the interactive session's question", func() bool { return len(b.server.MailboxQuestions()) == 2 })
	b.stop()
	if !b.heldRun(t, "task-old") {
		t.Fatal("the run was removed though the daemon stopped before Dash answered for it")
	}

	taken := b.server.MailboxDeliveries()
	dash.slow.Store(false)
	b.start(t)
	b.stateRemoved(t, "task-old")
	b.stop()
	if b.server.MailboxDeliveries() == taken {
		t.Error("Dash received nothing after the restart, want the unanswered question again")
	}
	if questions, beats := len(b.server.MailboxQuestions()), len(b.server.Heartbeats()); questions != 2 || beats != 1 {
		t.Errorf("Dash stored %d questions and %d heartbeats, want each question and heartbeat once", questions, beats)
	}
	if got := b.said.String(); strings.Contains(got, "never sent") {
		t.Errorf("output = %s, want nothing reported lost", got)
	}
}

// interceptedDash is a Dash in front of which answer may answer a request
// itself, by its path and body. Nil passes the request on.
type interceptedDash struct {
	mu     sync.Mutex
	answer func(path string, body []byte) *http.Response
}

func (d *interceptedDash) RoundTrip(r *http.Request) (*http.Response, error) {
	var body []byte
	if r.Body != nil {
		read, err := io.ReadAll(r.Body)
		if err != nil {
			return nil, err
		}
		body = read
	}
	d.mu.Lock()
	answer := d.answer(r.URL.Path, body)
	d.mu.Unlock()
	if answer != nil {
		answer.Request = r
		return answer, nil
	}
	again := r.Clone(r.Context())
	if r.Body != nil {
		again.Body = io.NopCloser(bytes.NewReader(body))
	}
	return http.DefaultTransport.RoundTrip(again)
}

func refusal(status int, body string) *http.Response {
	return &http.Response{StatusCode: status, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(body))}
}

const (
	backlog         = 250
	backlogArtifact = "b0000000-0000-4000-8000-000000000001"
)

// leaveBacklog leaves an old run with several batches of envelopes waiting: a
// question first, and the artifact it names last.
func (b *runBench) leaveBacklog(t *testing.T) {
	t.Helper()
	outbox := filepath.Join(b.openRun(t, "task-old").MailboxRoot(), "s-old", "outbox")
	if err := os.MkdirAll(outbox, 0o700); err != nil {
		t.Fatal(err)
	}
	question := func(number int, artifacts string) string {
		return fmt.Sprintf(`{"schemaVersion":"1.0","kind":"agent.question","id":"c0000000-0000-4000-8000-%012d","emittedAt":"2026-12-04T10:00:00Z","payload":{"sessionId":"s-old"%s}}`, number, artifacts)
	}
	put := func(name, content string) {
		if err := os.WriteFile(filepath.Join(outbox, name), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	put("0.json", question(0, `,"artifacts":[{"artifactId":"`+backlogArtifact+`"}]`))
	for i := 1; i < backlog-1; i++ {
		put(fmt.Sprintf("5-%03d.json", i), question(i, ""))
	}
	put("9.json", `{"schemaVersion":"1.0","kind":"agent.artifact","id":"a0000000-0000-4000-8000-000000000001","emittedAt":"2026-12-04T10:00:00Z","payload":{"artifactId":"`+backlogArtifact+`","version":1,"sessionId":"s-old","variants":[]}}`)
	b.endRun(t, "task-old", 8*24*time.Hour)
}

func TestServeSendsAllOfAWeekOldBacklogWhenDashTurnsABatchAway(t *testing.T) {
	stored, failed := false, false
	taken := 0
	tests := map[string]func(body []byte) *http.Response{
		"a question ahead of its artifact": func(body []byte) *http.Response {
			stored = stored || bytes.Contains(body, []byte(`"agent.artifact"`))
			if !stored && bytes.Contains(body, []byte(backlogArtifact)) {
				return refusal(http.StatusConflict, `{"hashes":[],"artifactIds":["`+backlogArtifact+`"]}`)
			}
			return nil
		},
		"one failure in the middle": func([]byte) *http.Response {
			taken++
			if taken == 2 {
				failed = true
				return refusal(http.StatusBadGateway, "")
			}
			return nil
		},
	}
	for name, answer := range tests {
		t.Run(name, func(t *testing.T) {
			b := newRunBench(t, writingScript)
			b.daemon.RunLastTry = time.Hour
			b.daemon.HTTPClient = &http.Client{Transport: &interceptedDash{answer: func(path string, body []byte) *http.Response {
				if !strings.HasSuffix(path, "/mailbox") {
					return nil
				}
				return answer(body)
			}}}
			b.leaveBacklog(t)

			b.start(t)
			b.stateRemoved(t, "task-old")
			b.stop()

			received := map[string]bool{}
			for _, envelope := range b.server.MailboxEnvelopes() {
				received[envelope] = true
			}
			if len(received) != backlog {
				t.Errorf("Dash received %d of %d envelopes", len(received), backlog)
			}
			if got := b.said.String(); strings.Contains(got, "never sent") || strings.Count(got, lastTry) != 1 {
				t.Errorf("output = %.900s, want one last try and nothing reported lost", got)
			}
		})
	}
	if !stored || !failed {
		t.Errorf("artifact taken = %v, batch failed = %v; want both to have happened", stored, failed)
	}
}

func beatsOf(session string, count int) []byte {
	var lines bytes.Buffer
	for seq := 1; seq <= count; seq++ {
		fmt.Fprintf(&lines, `{"schemaVersion":"1.0","kind":"agent.heartbeat","id":"%s-%d","emittedAt":"2026-12-04T10:00:00Z","payload":{"sessionId":"%s","seq":%d,"harness":"claude-code","status":"working"}}`+"\n", session, seq, session, seq)
	}
	return lines.Bytes()
}

func TestServeSendsAWeekOldRunsHeartbeatsPastASessionThatFails(t *testing.T) {
	tests := map[string]func(t *testing.T, b *runBench, outbox string){
		"a file that cannot be read": func(t *testing.T, b *runBench, outbox string) {
			if err := os.Mkdir(filepath.Join(outbox, "a.jsonl"), 0o700); err != nil {
				t.Fatal(err)
			}
		},
		"a session Dash fails on": func(t *testing.T, b *runBench, outbox string) {
			if err := os.WriteFile(filepath.Join(outbox, "a.jsonl"), beatsOf("s-failing", 1), 0o600); err != nil {
				t.Fatal(err)
			}
			b.daemon.HTTPClient = &http.Client{Transport: &interceptedDash{answer: func(_ string, body []byte) *http.Response {
				if bytes.Contains(body, []byte("s-failing")) {
					return refusal(http.StatusInternalServerError, "")
				}
				return nil
			}}}
		},
	}
	for name, plant := range tests {
		t.Run(name, func(t *testing.T) {
			b := newRunBench(t, writingScript)
			b.daemon.RunLastTry = shortTry
			outbox := filepath.Join(b.openRun(t, "task-old").HooksRoot(), "outbox")
			if err := os.MkdirAll(outbox, 0o700); err != nil {
				t.Fatal(err)
			}
			plant(t, b, outbox)
			for _, session := range []string{"s-1", "s-2"} {
				if err := os.WriteFile(filepath.Join(outbox, session+".jsonl"), beatsOf(session, 1), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			b.endRun(t, "task-old", 8*24*time.Hour)

			b.start(t)
			b.stateRemoved(t, "task-old")
			b.stop()

			if got := len(b.server.Heartbeats()); got != 2 {
				t.Errorf("Dash stored %d heartbeats, want those of both other sessions", got)
			}
			if got := b.said.String(); strings.Count(got, "never sent") != 1 {
				t.Errorf("output = %s, want what could not be sent reported once", got)
			}
		})
	}
}

// leaveBeats leaves an old run with that many heartbeats waiting for a Dash
// that takes an eighth of the last try over each batch, and answers its folders.
func (b *runBench) leaveBeats(t *testing.T, beats int) runstate.State {
	t.Helper()
	b.daemon.RunLastTry = patientTry
	b.daemon.HTTPClient = &http.Client{Transport: &interceptedDash{answer: func(path string, _ []byte) *http.Response {
		if strings.HasSuffix(path, "/heartbeats/batch") {
			time.Sleep(patientTry / 8)
		}
		return nil
	}}}
	state := b.openRun(t, "task-old")
	outbox := filepath.Join(state.HooksRoot(), "outbox")
	if err := errors.Join(os.MkdirAll(outbox, 0o700), os.WriteFile(filepath.Join(outbox, "s-old.jsonl"), beatsOf("s-old", beats), 0o600)); err != nil {
		t.Fatal(err)
	}
	b.endRun(t, "task-old", 8*24*time.Hour)
	return state
}

func TestServeGoesOnWithAWeekOldBacklogThatIsStillShrinking(t *testing.T) {
	b := newRunBench(t, writingScript)
	const beats = 3000
	b.leaveBeats(t, beats)

	b.start(t)
	b.stateRemoved(t, "task-old")
	b.stop()

	if got := len(b.server.Heartbeats()); got != beats {
		t.Errorf("Dash stored %d of %d heartbeats, want all though they took several times the last try", got, beats)
	}
}

func TestServeDoesNotCountTheTimeAnotherProcessIsTheSender(t *testing.T) {
	b := newRunBench(t, writingScript)
	const window = 2 * time.Second
	b.daemon.RunLastTry = window
	b.server.SetMailboxOutage(true)
	b.server.SetOutage(true)
	b.oldRun(t, "task-old", 8*24*time.Hour)

	b.start(t)
	waitFor(t, "the last try", func() bool { return strings.Contains(b.said.String(), lastTry) })
	letGo := b.anotherSender(t)
	const keeping = "keeping the state folders of task task-old"
	lost := b.stoppedSending(t)
	waitFor(t, "the last try to have been over", func() bool { return time.Since(lost) > window+window/4 })
	if !b.heldRun(t, "task-old") {
		t.Fatal("the run was removed while another process was the sender")
	}

	refused := b.server.MailboxRequests()
	letGo()
	waitFor(t, "the daemon to send again", func() bool { return b.server.MailboxRequests() > refused+1 })
	b.server.SetMailboxOutage(false)
	b.server.SetOutage(false)
	b.stateRemoved(t, "task-old")
	b.stop()
	b.wantDelivered(t)
	if got := b.said.String(); strings.Count(got, lastTry) != 1 || strings.Count(got, keeping) != 1 {
		t.Errorf("output = %s, want each line once", got)
	}
}

func TestServeEndsTheLastTryAtItsLimitHoweverMuchGetsThrough(t *testing.T) {
	b := newRunBench(t, writingScript)
	b.daemon.RunLastTry, b.daemon.RunLastTryLimit = time.Hour, shortTry
	outbox := filepath.Join(b.openRun(t, "task-old").HooksRoot(), "outbox")
	sparse := filepath.Join(outbox, "s-old.jsonl")
	if err := errors.Join(os.MkdirAll(outbox, 0o700), os.WriteFile(sparse, nil, 0o600), os.Truncate(sparse, 1<<40)); err != nil {
		t.Fatal(err)
	}
	b.endRun(t, "task-old", 8*24*time.Hour)

	b.start(t)
	b.stateRemoved(t, "task-old")
	b.stop()

	if got := b.said.String(); !strings.Contains(got, "never sent") || !strings.Contains(got, "s-old.jsonl") {
		t.Errorf("output = %s, want the heartbeats reported", got)
	}
	log, err := os.ReadFile(filepath.Join(b.daemon.HooksState.Root, "relay.log"))
	if got := strings.Count(string(log), "was passed over"); err != nil || got != 1 {
		t.Errorf("relay.log says %d times, %v, that something was passed over, want once for the file", got, err)
	}
}

// lockRuns keeps the folders of runs from being removed until unlock.
func (b *runBench) lockRuns(t *testing.T) (unlock func()) {
	t.Helper()
	runs := b.template.States.Dir
	if err := os.Chmod(runs, 0o500); err != nil {
		t.Fatal(err)
	}
	unlock = func() {
		if err := os.Chmod(runs, 0o700); err != nil {
			t.Error(err)
		}
	}
	t.Cleanup(unlock)
	return unlock
}

const notRemoved = "remove the state folders of task task-old"

func TestServeSendsNothingMoreForARunItReportedAndCannotRemove(t *testing.T) {
	skipIfModesAreIgnored(t)
	b := newRunBench(t, writingScript)
	b.daemon.RunLastTry = shortTry
	var posts atomic.Int32
	b.daemon.HTTPClient = &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
		if r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/mailbox") {
			posts.Add(1)
		}
		return http.DefaultTransport.RoundTrip(r)
	})}
	b.server.SetMailboxOutage(true)
	b.server.SetOutage(true)
	b.oldRun(t, "task-old", 8*24*time.Hour)
	unlock := b.lockRuns(t)

	b.start(t)
	waitFor(t, "the removal to fail", func() bool { return strings.Contains(b.said.String(), notRemoved) })
	failed, begun := time.Now(), posts.Load()
	if begun == 0 {
		t.Fatal("no mailbox request was counted before the removal failed")
	}
	waitFor(t, "more tries to remove it", func() bool { return time.Since(failed) > 2*shortTry })
	if got := posts.Load(); got != begun {
		t.Errorf("began %d more mailbox requests, want none", got-begun)
	}
	unlock()
	b.stateRemoved(t, "task-old")
	b.stop()

	for _, line := range []string{notRemoved, "never sent", "could not send the mailbox", "could not send heartbeats"} {
		if got := strings.Count(b.said.String(), line); got != 1 {
			t.Errorf("said %q %d times, want once:\n%s", line, got, b.said.String())
		}
	}
}

func TestServeStillSendsWhatComesInWhileItCannotRemoveARun(t *testing.T) {
	skipIfModesAreIgnored(t)
	b := newRunBench(t, writingScript)
	state := b.openRun(t, "task-old")
	b.endRun(t, "task-old", 8*24*time.Hour)
	unlock := b.lockRuns(t)

	b.start(t)
	waitFor(t, "the removal to fail", func() bool { return strings.Contains(b.said.String(), notRemoved) })
	plantWaiting(t, state, "s-task-old")
	waitFor(t, "what came in to be sent", func() bool {
		return len(b.server.MailboxQuestions()) == 1 && len(b.server.Heartbeats()) == 1
	})
	unlock()
	b.stateRemoved(t, "task-old")
	b.stop()
	b.wantDelivered(t)
}

func TestServeGivesARunThatGoesOnAfterAFailedRemovalAWeekOfItsOwn(t *testing.T) {
	skipIfModesAreIgnored(t)
	b := newRunBench(t, writingScript)
	b.daemon.RunPoll, b.daemon.RunLastTry = 50*time.Millisecond, shortTry
	b.server.SetMailboxOutage(true)
	b.server.SetOutage(true)
	b.oldRun(t, "task-old", 8*24*time.Hour)
	unlock := b.lockRuns(t)
	b.start(t)
	waitFor(t, "the removal to fail", func() bool { return strings.Contains(b.said.String(), notRemoved) })

	unlock()
	b.openRun(t, "task-old")
	if err := b.template.States.End("task-old"); err != nil {
		t.Fatal(err)
	}
	const keeping = "keeping the state folders of task task-old"
	waitFor(t, "the daemon to keep what the run left", func() bool {
		return strings.Contains(b.said.String(), keeping) || !b.heldRun(t, "task-old")
	})
	if !b.heldRun(t, "task-old") {
		t.Fatal("the run was removed with what it just left unsent")
	}
	b.server.SetMailboxOutage(false)
	b.server.SetOutage(false)
	b.stateRemoved(t, "task-old")
	b.stop()

	if questions, beats := len(b.server.MailboxQuestions()), len(b.server.Heartbeats()); questions != 1 || beats != 1 {
		t.Errorf("Dash stored %d questions and %d heartbeats, want 1 of each", questions, beats)
	}
}

func TestServeCountsOnlyItsOwnTimeAsTheSenderTowardsTheLimit(t *testing.T) {
	b := newRunBench(t, writingScript)
	const limit = 4 * time.Second
	b.daemon.RunLastTry, b.daemon.RunLastTryLimit = time.Hour, limit
	b.server.SetMailboxOutage(true)
	b.server.SetOutage(true)
	b.oldRun(t, "task-old", 8*24*time.Hour)

	b.start(t)
	waitFor(t, "the last try", func() bool { return strings.Contains(b.said.String(), lastTry) })
	began := time.Now()
	waitFor(t, "half the limit to pass", func() bool { return time.Since(began) > limit/2 })
	letGo := b.anotherSender(t)
	lost := b.stoppedSending(t)
	waitFor(t, "the rest of the limit to pass", func() bool { return time.Since(lost) > limit*3/4 })
	if !b.heldRun(t, "task-old") {
		t.Fatal("the run was removed while another process was the sender")
	}

	refused := b.server.MailboxRequests()
	letGo()
	waitFor(t, "the daemon to be the sender again", func() bool {
		return b.server.MailboxRequests() > refused || !b.heldRun(t, "task-old")
	})
	back := time.Now()
	b.stateRemoved(t, "task-old")
	after := time.Since(back)
	b.stop()
	if held := lost.Sub(began) + after; held < limit*7/8 {
		t.Errorf("gave up after %s as the sender, want %s", held, limit)
	}
	if after > limit*3/4 {
		t.Errorf("went on for %s after the claim came back, want only what was left of %s", after, limit)
	}
}

func TestServeGoesOnWithAWeekOldRunWhileItsArtifactsAreBeingUploaded(t *testing.T) {
	for _, held := range []bool{false, true} {
		t.Run(fmt.Sprintf("held=%v", held), func(t *testing.T) {
			b := newRunBench(t, writingScript)
			b.daemon.RunLastTry = shortTry
			b.daemon.HTTPClient = &http.Client{Transport: &interceptedDash{answer: func(path string, body []byte) *http.Response {
				if strings.Contains(path, "/artifacts/") && (held || body != nil) {
					time.Sleep(shortTry / 10)
				}
				return nil
			}}}
			session := filepath.Join(b.openRun(t, "task-old").MailboxRoot(), "s-old")
			if err := errors.Join(os.MkdirAll(filepath.Join(session, "outbox"), 0o700), os.MkdirAll(filepath.Join(session, "artifacts"), 0o700)); err != nil {
				t.Fatal(err)
			}
			const artifacts = 30
			for i := range artifacts {
				content := fmt.Sprintf("# plan %d", i)
				digest := sha256.Sum256([]byte(content))
				hash := hex.EncodeToString(digest[:])
				if held {
					b.server.HoldArtifact(hash)
				}
				envelope := fmt.Sprintf(`{"schemaVersion":"1.0","kind":"agent.artifact","id":"a0000000-0000-4000-8000-%012d","emittedAt":"2026-12-04T10:00:00Z","payload":{"artifactId":"b0000000-0000-4000-8000-%012d","version":1,"sessionId":"s-old","kind":"markdown","title":"Plan","widths":["wide"],"variants":[{"key":"v","label":"V","content":{"sha256":"%s","mediaType":"text/markdown","bytes":%d}}]}}`, i, i, hash, len(content))
				if err := errors.Join(
					os.WriteFile(filepath.Join(session, "artifacts", hash), []byte(content), 0o600),
					os.WriteFile(filepath.Join(session, "outbox", fmt.Sprintf("%02d.json", i)), []byte(envelope), 0o600),
				); err != nil {
					t.Fatal(err)
				}
			}
			b.endRun(t, "task-old", 8*24*time.Hour)

			b.start(t)
			b.stateRemoved(t, "task-old")
			b.stop()

			if got := len(b.server.MailboxArtifacts()); got != artifacts {
				t.Errorf("Dash stored %d of %d artifacts, want all though their content took several times the last try", got, artifacts)
			}
			if got := b.said.String(); strings.Contains(got, "never sent") {
				t.Errorf("output = %s, want nothing reported lost", got)
			}
		})
	}
}

func TestServeGivesUpOnAWeekOldArtifactDashHoldsButNeverTakes(t *testing.T) {
	b := newRunBench(t, writingScript)
	b.daemon.RunLastTry = shortTry
	outbox := filepath.Join(b.openRun(t, "task-old").MailboxRoot(), "s-old", "outbox")
	b.server.HoldArtifact(contentHash())
	b.server.WithholdArtifact(contentHash())
	envelope := `{"schemaVersion":"1.0","kind":"agent.artifact","id":"a0000000-0000-4000-8000-000000000001","emittedAt":"2026-12-04T10:00:00Z","payload":{"artifactId":"` + backlogArtifact + `","version":1,"sessionId":"s-old","kind":"markdown","title":"Plan","widths":["wide"],"variants":[{"key":"v","label":"V","content":{"sha256":"` + contentHash() + `","mediaType":"text/markdown","bytes":6}}]}}`
	if err := errors.Join(os.MkdirAll(outbox, 0o700), os.WriteFile(filepath.Join(outbox, "artifact.json"), []byte(envelope), 0o600)); err != nil {
		t.Fatal(err)
	}
	b.endRun(t, "task-old", 8*24*time.Hour)

	b.start(t)
	b.stateRemoved(t, "task-old")
	b.stop()

	if asked := len(b.server.ArtifactHeads()); asked < 2 {
		t.Errorf("Dash was asked %d times whether it holds the content, want it asked again after each 409", asked)
	}
	if got := b.said.String(); !strings.Contains(got, "never sent") || !strings.Contains(got, "artifact.json") {
		t.Errorf("output = %s, want the artifact reported", got)
	}
}

func TestServeGoesOnWithAWeekOldBacklogAfterAPassingReadError(t *testing.T) {
	skipIfModesAreIgnored(t)
	b := newRunBench(t, writingScript)
	const beats = 3000
	outbox := filepath.Join(b.leaveBeats(t, beats).HooksRoot(), "outbox")

	b.start(t)
	waitFor(t, "the first heartbeats", func() bool { return len(b.server.Heartbeats()) > 0 })
	unlock := lock(t, outbox)
	waitFor(t, "the read error", func() bool { return strings.Contains(b.said.String(), "could not send heartbeats") })
	b.morePolls(t)
	unlock()
	b.stateRemoved(t, "task-old")
	b.stop()

	if got := len(b.server.Heartbeats()); got != beats {
		t.Errorf("Dash stored %d of %d heartbeats, want all though the outbox could not be read for a moment", got, beats)
	}
}

func TestServeSendsWhatAWeekOldRunLeftOnceItsFolderCanBeOpened(t *testing.T) {
	skipIfModesAreIgnored(t)
	b := newRunBench(t, writingScript)
	const beats = 1000
	unlockFolder := lock(t, b.leaveBeats(t, beats).Dir)
	unlockRuns := b.lockRuns(t)

	b.start(t)
	waitFor(t, "the removal to fail", func() bool { return strings.Contains(b.said.String(), notRemoved) })
	b.morePolls(t)
	unlockFolder()
	waitFor(t, "the last try", func() bool { return len(b.server.Heartbeats()) > 0 })
	unlockRuns()
	b.stateRemoved(t, "task-old")
	b.stop()

	if got := len(b.server.Heartbeats()); got != beats {
		t.Errorf("Dash stored %d of %d heartbeats, want all once the folder could be opened", got, beats)
	}
	for _, line := range []string{notRemoved, "though they could not be opened", lastTry} {
		if got := strings.Count(b.said.String(), line); got != 1 {
			t.Errorf("said %q %d times, want once:\n%s", line, got, b.said.String())
		}
	}
}

func TestServeDoesNotTryARunAgainThatItReportedOnceItCanSend(t *testing.T) {
	skipIfModesAreIgnored(t)
	b := newRunBench(t, writingScript)
	b.daemon.RunLastTry = shortTry
	b.server.SetMailboxOutage(true)
	b.server.SetOutage(true)
	b.oldRun(t, "task-old", 8*24*time.Hour)
	unlock := b.lockRuns(t)
	b.start(t)
	waitFor(t, "the removal to fail", func() bool { return strings.Contains(b.said.String(), notRemoved) })

	letGo := b.anotherSender(t)
	taken := time.Now()
	waitFor(t, "the daemon to have noticed the other sender", func() bool { return time.Since(taken) > 2*time.Second })
	b.server.SetMailboxOutage(false)
	b.server.SetOutage(false)
	letGo()
	b.morePolls(t)
	released := time.Now()
	waitFor(t, "more tries to remove it", func() bool { return time.Since(released) > 2*shortTry })
	unlock()
	b.stateRemoved(t, "task-old")
	b.stop()

	if questions, beats := len(b.server.MailboxQuestions()), len(b.server.Heartbeats()); questions != 0 || beats != 0 {
		t.Errorf("Dash stored %d questions and %d heartbeats of a run reported as never sent", questions, beats)
	}
	if got := strings.Count(b.said.String(), "never sent"); got != 1 {
		t.Errorf("reported the loss %d times, want once:\n%s", got, b.said.String())
	}
}
