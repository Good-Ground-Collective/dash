package command_test

import (
	"bytes"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const lastTry = "trying one last time to send what it left"

// anotherSender has a live process that is not the daemon hold the claim to
// send, and answers a function that ends it.
func (b *runBench) anotherSender(t *testing.T) (letGo func()) {
	t.Helper()
	path := b.daemon.HooksState.RelayPID()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(strconv.Itoa(os.Getppid())), 0o644); err != nil {
		t.Fatal(err)
	}
	return func() {
		if err := os.Remove(path); err != nil {
			t.Fatal(err)
		}
	}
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
	b.daemon.RunLastTry = 300 * time.Millisecond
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
