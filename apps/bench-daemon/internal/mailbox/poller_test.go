package mailbox_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	firstQuestion  = "0b6f2a3e-5c1d-4e8a-9f27-3d4c5b6a7e81"
	secondQuestion = "1c7a3b4f-6d2e-4f9b-8a38-4e5d6c7b8f92"
	testReporter   = "bench-laptop"
)

// syncedBuffer lets the poller's two loops share one Out.
type syncedBuffer struct {
	mu     sync.Mutex
	buffer bytes.Buffer
}

func (b *syncedBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buffer.Write(p)
}

func (b *syncedBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buffer.String()
}

// clientLink is the Link a Poller uses against the fake Dash, under whichever key the rig holds.
type clientLink struct{ rig *rig }

func (l clientLink) FetchInbox(ctx context.Context) (dash.InboxBatch, error) {
	return l.rig.client.FetchInbox(ctx, testReporter, *l.rig.key.Load())
}

func (l clientLink) AckInbox(ctx context.Context, ids []string) (dash.InboxAck, error) {
	return l.rig.client.AckInbox(ctx, testReporter, *l.rig.key.Load(), ids)
}

func (l clientLink) FetchStops(ctx context.Context) ([]standards.AgentStopV1, error) {
	return l.rig.client.FetchStops(ctx, testReporter, *l.rig.key.Load())
}

func (l clientLink) AckStops(ctx context.Context, ids []string) (dash.StopAck, error) {
	return l.rig.client.AckStops(ctx, testReporter, *l.rig.key.Load(), ids)
}

func (l clientLink) FetchPresence(ctx context.Context, etag string) (dash.Presence, error) {
	return l.rig.client.FetchPresence(ctx, testReporter, *l.rig.key.Load(), etag)
}

type pollerRig struct {
	*rig
	questions *mailbox.OpenQuestions
	out       *syncedBuffer
	away      string
	poller    *mailbox.Poller
}

func newPollerRig(t *testing.T) *pollerRig {
	t.Helper()

	r := newRig(t)
	p := &pollerRig{rig: r, questions: &mailbox.OpenQuestions{Path: filepath.Join(t.TempDir(), "state", "relay-open-questions.json")}, out: &syncedBuffer{}, away: filepath.Join(t.TempDir(), "state", "away.json")}
	p.poller = &mailbox.Poller{
		Link:      clientLink{rig: r},
		Root:      r.root,
		AwayCache: p.away,
		Questions: p.questions,
		Out:       p.out,
		RelayLog:  r.log.write,
		Timing: mailbox.Timing{
			BusyPoll:     2 * time.Millisecond,
			IdlePoll:     2 * time.Millisecond,
			PresencePoll: 2 * time.Millisecond,
			RejectedPoll: 300 * time.Millisecond,
			MinBackoff:   time.Millisecond,
			MaxBackoff:   10 * time.Millisecond,
		},
	}
	return p
}

func (p *pollerRig) run(t *testing.T) (stop func()) {
	t.Helper()

	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() {
		defer close(done)
		p.poller.Run(ctx)
	}()

	var once bool
	stop = func() {
		if once {
			return
		}
		once = true
		cancel()
		<-done
	}
	t.Cleanup(stop)
	return stop
}

func (p *pollerRig) session(t *testing.T, name string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Join(p.root, name), 0o755); err != nil {
		t.Fatal(err)
	}
}

func (p *pollerRig) inboxFile(session, questionID string) string {
	return filepath.Join(p.root, session, "inbox", questionID+".answer.json")
}

func answerFor(questionID, session string) string {
	return fmt.Sprintf(
		`{"schemaVersion":"1.0","kind":"agent.answer","id":"9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d","emittedAt":"2026-12-04T10:00:00Z","payload":{"questionId":%q,"sessionId":%q,"outcome":"answered","answeredIn":"dash","answers":[{"question":"Ship it?","selected":["Yes"]}]}}`,
		questionID, session,
	)
}

func acknowledged(p *pollerRig) func() bool {
	return func() bool { return len(p.server.AcknowledgedAnswers()) > 0 }
}

func (p *pollerRig) openQuestionAged(age time.Duration) {
	var elapsed atomic.Int64
	start := time.Now()
	p.questions.Now = func() time.Time { return start.Add(time.Duration(elapsed.Load())) }
	p.questions.Open(firstQuestion)
	elapsed.Store(int64(age))
}

func TestPollerDropsAndLogsAQuestionNobodyAnsweredWithinTheAwaitTimeout(t *testing.T) {
	p := newPollerRig(t)
	p.openQuestionAged(time.Hour + 5*time.Minute + time.Second)
	stop := p.run(t)

	waitFor(t, "the stale question to be dropped", func() bool { return !p.questions.Any() })
	stop()

	if got := p.log.text(); !strings.Contains(got, firstQuestion) || !strings.Contains(got, "await timeout") {
		t.Errorf("relay log = %q, want the dropped question", got)
	}
}

func TestPollerKeepsAQuestionStillWithinTheAwaitTimeout(t *testing.T) {
	p := newPollerRig(t)
	p.openQuestionAged(time.Hour)
	stop := p.run(t)

	time.Sleep(50 * time.Millisecond)
	stop()

	if !p.questions.Any() {
		t.Error("Any() = false, want the question still open within the await timeout")
	}
}

func TestPollerStillWritesAndAcknowledgesTheAnswerToAnExpiredQuestion(t *testing.T) {
	p := newPollerRig(t)
	p.session(t, "s1")
	p.openQuestionAged(2 * time.Hour)
	p.questions.Expire()
	p.server.QueueAnswer(answerFor(firstQuestion, "s1"))
	stop := p.run(t)

	waitFor(t, "the acknowledgement", acknowledged(p))
	waitFor(t, "the acknowledgement to be confirmed", func() bool { return !p.questions.Any() })
	stop()

	if _, err := os.Stat(p.inboxFile("s1", firstQuestion)); err != nil {
		t.Errorf("answer file missing: %v", err)
	}
	if diff := cmp.Diff([][]string{{firstQuestion}}, p.server.AcknowledgedAnswers()); diff != "" {
		t.Errorf("acknowledgements (-want +got):\n%s", diff)
	}
}

func TestPollerWritesAnAnswerIntoTheInboxAndAcknowledgesIt(t *testing.T) {
	p := newPollerRig(t)
	p.session(t, "s1")
	p.server.QueueAnswer(answerFor(firstQuestion, "s1"))
	p.questions.Open(firstQuestion)
	stop := p.run(t)

	waitFor(t, "the acknowledgement", acknowledged(p))
	waitFor(t, "the question to stop being awaited", func() bool { return !p.questions.Any() })
	stop()

	file := p.inboxFile("s1", firstQuestion)
	raw, err := os.ReadFile(file)
	if err != nil {
		t.Fatalf("answer file missing: %v", err)
	}
	var written map[string]any
	if err := json.Unmarshal(raw, &written); err != nil {
		t.Fatalf("answer file is not JSON: %v", err)
	}
	payload, _ := written["payload"].(map[string]any)
	if written["kind"] != "agent.answer" || payload["questionId"] != firstQuestion || payload["outcome"] != "answered" {
		t.Errorf("answer file = %s, want the agent.answer envelope", raw)
	}
	info, err := os.Stat(file)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Errorf("answer file mode = %v, want 0600", info.Mode().Perm())
	}
	entries, err := os.ReadDir(filepath.Dir(file))
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 {
		t.Errorf("inbox holds %d entries, want only the answer, no temporary file", len(entries))
	}
	if diff := cmp.Diff([][]string{{firstQuestion}}, p.server.AcknowledgedAnswers()); diff != "" {
		t.Errorf("acknowledgements (-want +got):\n%s", diff)
	}
	if p.questions.Any() {
		t.Error("the question is still awaited after its answer was written and acknowledged")
	}
}

func TestPollerAcknowledgesNothingWhileTheAnswerCannotBeWritten(t *testing.T) {
	p := newPollerRig(t)
	p.session(t, "s1")
	if err := os.WriteFile(filepath.Join(p.root, "s1", "inbox"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	p.server.QueueAnswer(answerFor(firstQuestion, "s1"))
	p.questions.Open(firstQuestion)
	stop := p.run(t)

	waitFor(t, "the failed write to be logged", func() bool {
		return strings.Contains(p.log.text(), "could not write the inbox file "+firstQuestion+".answer.json")
	})
	waitFor(t, "a second look at the answer", func() bool { return p.server.AnswerFetches() >= 3 })
	if acks := p.server.AcknowledgedAnswers(); len(acks) != 0 {
		t.Fatalf("acknowledged %v before the answer was written", acks)
	}
	if !p.questions.Any() {
		t.Error("the question stopped being awaited before its answer was written")
	}

	if err := os.Remove(filepath.Join(p.root, "s1", "inbox")); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "the acknowledgement once the inbox works", acknowledged(p))
	stop()

	if _, err := os.Stat(p.inboxFile("s1", firstQuestion)); err != nil {
		t.Errorf("answer file after the retry: %v", err)
	}
}

func TestPollerTreatsAnExistingAnswerFileAsWrittenWhenDashHandsItOverAgain(t *testing.T) {
	p := newPollerRig(t)
	p.session(t, "s1")
	file := p.inboxFile("s1", firstQuestion)
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte("already here"), 0o600); err != nil {
		t.Fatal(err)
	}
	p.server.QueueAnswer(answerFor(firstQuestion, "s1"))
	stop := p.run(t)

	waitFor(t, "the acknowledgement", acknowledged(p))
	stop()

	raw, err := os.ReadFile(file)
	if err != nil || string(raw) != "already here" {
		t.Errorf("answer file = %q, %v; want it left as it was", raw, err)
	}
	if diff := cmp.Diff([][]string{{firstQuestion}}, p.server.AcknowledgedAnswers()); diff != "" {
		t.Errorf("acknowledgements (-want +got):\n%s", diff)
	}
}

func TestPollerRedeliversAnAnswerUntilItIsAcknowledged(t *testing.T) {
	p := newPollerRig(t)
	p.session(t, "s1")
	p.server.QueueAnswer(answerFor(firstQuestion, "s1"))
	p.server.RefuseAnswerRoutes(503)
	stop := p.run(t)

	waitFor(t, "asking while Dash is down", func() bool { return p.server.AnswerFetches() >= 2 })
	if _, err := os.Stat(p.inboxFile("s1", firstQuestion)); err == nil {
		t.Fatal("answer written while Dash was down")
	}
	p.server.RefuseAnswerRoutes(0)
	waitFor(t, "the acknowledgement", acknowledged(p))
	stop()

	if _, err := os.Stat(p.inboxFile("s1", firstQuestion)); err != nil {
		t.Errorf("answer file: %v", err)
	}
}

func TestPollerLogsAndAcknowledgesAnAnswerForASessionWithNoFolder(t *testing.T) {
	p := newPollerRig(t)
	p.server.QueueAnswer(answerFor(firstQuestion, "gone"))
	p.questions.Open(firstQuestion)
	stop := p.run(t)

	// The poller stops awaiting a question only once Dash has answered the
	// acknowledgement, a moment after the fake records it.
	waitFor(t, "the acknowledgement", acknowledged(p))
	waitFor(t, "the question to stop being awaited", func() bool { return !p.questions.Any() })
	stop()

	if diff := cmp.Diff([][]string{{firstQuestion}}, p.server.AcknowledgedAnswers()); diff != "" {
		t.Errorf("acknowledgements (-want +got):\n%s", diff)
	}
	if _, err := os.Stat(filepath.Join(p.root, "gone")); err == nil {
		t.Error("the session folder was created, want nothing written")
	}
	if got := p.log.text(); !strings.Contains(got, firstQuestion) || !strings.Contains(got, "no mailbox folder") {
		t.Errorf("relay log = %q, want the dropped answer", got)
	}
}

func TestPollerAcknowledgesAnUnreadableAnswerOnlyWhenItNamesAQuestion(t *testing.T) {
	p := newPollerRig(t)
	p.server.QueueAnswer(fmt.Sprintf(`{"kind":"agent.answer","payload":{"questionId":%q}}`, secondQuestion))
	p.server.QueueAnswer(`{"kind":"agent.answer","payload":{"questionId":"not-a-uuid"}}`)
	stop := p.run(t)

	waitFor(t, "the acknowledgement", acknowledged(p))
	waitFor(t, "both to be logged", func() bool {
		return strings.Count(p.log.text(), "not a valid answer, status or comment") >= 2
	})
	stop()

	for _, ids := range p.server.AcknowledgedAnswers() {
		if diff := cmp.Diff([]string{secondQuestion}, ids); diff != "" {
			t.Errorf("acknowledged (-want +got):\n%s", diff)
		}
	}
}

func TestPollerAsksQuicklyOnlyWhileAQuestionAwaitsItsAnswer(t *testing.T) {
	p := newPollerRig(t)
	p.poller.Timing.BusyPoll = 2 * time.Millisecond
	p.poller.Timing.IdlePoll = time.Hour
	stop := p.run(t)

	waitFor(t, "the first ask", func() bool { return p.server.AnswerFetches() >= 1 })
	time.Sleep(100 * time.Millisecond)
	if got := p.server.AnswerFetches(); got != 1 {
		t.Fatalf("asked %d times at an hour's idle pace, want 1", got)
	}

	p.questions.Open(firstQuestion)
	waitFor(t, "frequent asking", func() bool { return p.server.AnswerFetches() >= 8 })
	stop()
}

func TestPollerAsksQuicklyAsSoonAsAQuestionIsAwaitedWhileSleepingAtALongIdlePace(t *testing.T) {
	p := newPollerRig(t)
	p.poller.Timing.BusyPoll = 2 * time.Millisecond
	p.poller.Timing.IdlePoll = time.Hour
	p.run(t)

	waitFor(t, "the first ask", func() bool { return p.server.AnswerFetches() >= 1 })
	time.Sleep(50 * time.Millisecond)

	p.questions.Open(firstQuestion)
	waitFor(t, "the answers to be asked for again", func() bool { return p.server.AnswerFetches() >= 3 })
}

func TestPollerDoesNotLetAWakeCutShortTheRejectedWait(t *testing.T) {
	p := newPollerRig(t)
	p.poller.Timing.IdlePoll = time.Hour
	p.poller.Timing.RejectedPoll = time.Hour
	p.server.RefuseAnswerRoutes(http.StatusUnauthorized)
	p.run(t)

	waitFor(t, "the first ask", func() bool { return p.server.AnswerFetches() >= 1 })
	p.questions.Open(firstQuestion)
	time.Sleep(100 * time.Millisecond)
	if got := p.server.AnswerFetches(); got != 1 {
		t.Fatalf("asked %d times, want the rejected wait to hold at 1", got)
	}
}

func TestPollerDoesNotLetAWakeCutShortTheBackoffWait(t *testing.T) {
	p := newPollerRig(t)
	p.poller.Timing.IdlePoll = time.Millisecond
	p.poller.Timing.MinBackoff = time.Hour
	p.poller.Timing.MaxBackoff = time.Hour
	p.server.RefuseAnswerRoutes(http.StatusServiceUnavailable)
	p.run(t)

	waitFor(t, "the failure to be reported", func() bool {
		return strings.Contains(p.out.String(), "could not ask Dash for answers")
	})
	p.questions.Open(firstQuestion)
	time.Sleep(100 * time.Millisecond)
	if got := p.server.AnswerFetches(); got != 1 {
		t.Fatalf("asked %d times, want the backoff wait to hold at 1", got)
	}
}

func TestPollerStopsAwaitingAQuestionTheForwarderSawTheAgentSettle(t *testing.T) {
	r := newRig(t)
	awaiting := &mailbox.OpenQuestions{Path: filepath.Join(t.TempDir(), "relay-open-questions.json")}
	forwarder := r.forwarder()
	forwarder.Questions = awaiting

	r.server.SetMailboxAcceptsAnswers(true)
	r.writeQuestion(t, "s1", firstQuestion)
	stop := r.start(t, forwarder)
	waitFor(t, "the question to be awaited", awaiting.Any)

	r.write(t, "s1", "answer.json", fmt.Sprintf(`{"schemaVersion":"1.0","kind":"agent.answer","id":"x","emittedAt":"2026-12-04T10:00:00Z","payload":{"questionId":%q}}`, firstQuestion))
	waitFor(t, "the agent's own answer to settle it", func() bool { return !awaiting.Any() })
	stop()
}

func TestForwarderDoesNotAwaitAQuestionDashRefused(t *testing.T) {
	r := newRig(t)
	awaiting := &mailbox.OpenQuestions{Path: filepath.Join(t.TempDir(), "relay-open-questions.json")}
	forwarder := r.forwarder()
	forwarder.Questions = awaiting

	r.server.RefuseMailboxID(firstQuestion, "malformed")
	path := r.write(t, "s1", firstQuestion+".json", fmt.Sprintf(`{"schemaVersion":"1.0","kind":"agent.question","id":%q,"payload":{"sessionId":"s1"}}`, firstQuestion))
	stop := r.start(t, forwarder)
	waitFor(t, "the file to be deleted", func() bool {
		_, err := os.Stat(path)
		return err != nil
	})
	stop()

	if awaiting.Any() {
		t.Error("a question Dash refused as invalid is awaited")
	}

	raw, err := os.ReadFile(filepath.Join(r.root, "s1", "inbox", firstQuestion+".answer.json"))
	if err != nil {
		t.Fatalf("the refusal was not written to the inbox: %v", err)
	}
	var answer standards.AgentAnswerV1
	if err := json.Unmarshal(raw, &answer); err != nil {
		t.Fatalf("the inbox file %s is not an agent.answer: %v", raw, err)
	}
	if answer.Payload.Outcome != standards.AgentAnswerV1PayloadOutcomeRefused || answer.Payload.QuestionID != firstQuestion {
		t.Errorf("answer = %+v, want a refusal of question %s", answer.Payload, firstQuestion)
	}
	want := []standards.AgentAnswerV1PayloadIssuesElem{{Path: "payload", Message: "refused by the test"}}
	if diff := cmp.Diff(want, answer.Payload.Issues); diff != "" {
		t.Errorf("issues mismatch (-want +got):\n%s", diff)
	}
}

var fetchedAtPattern = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$`)

type awayReading struct {
	Away      bool    `json:"away"`
	UpdatedAt *string `json:"updatedAt"`
	FetchedAt string  `json:"fetchedAt"`
}

func (p *pollerRig) reading(t *testing.T) (awayReading, bool) {
	t.Helper()

	raw, err := os.ReadFile(p.away)
	if err != nil {
		return awayReading{}, false
	}
	var reading awayReading
	if err := json.Unmarshal(raw, &reading); err != nil {
		t.Fatalf("away.json = %q is not JSON: %v", raw, err)
	}
	return reading, true
}

func TestPollerCachesPresenceAndOnlyRenewsFetchedAtOnA304(t *testing.T) {
	p := newPollerRig(t)
	changed := "2026-12-04T09:30:00.000Z"
	p.server.SetPresence(true, &changed)
	var tick time.Duration
	var mu sync.Mutex
	p.poller.Now = func() time.Time {
		mu.Lock()
		defer mu.Unlock()
		tick += time.Second
		return time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC).Add(tick)
	}
	stop := p.run(t)

	waitFor(t, "away.json", func() bool { _, ok := p.reading(t); return ok })
	waitFor(t, "a conditional request answered 304", func() bool {
		requests := p.server.PresenceRequests()
		return len(requests) >= 3 && requests[1] != ""
	})
	first, _ := p.reading(t)
	waitFor(t, "fetchedAt to be renewed", func() bool {
		next, _ := p.reading(t)
		return next.FetchedAt != first.FetchedAt
	})

	got, _ := p.reading(t)
	if !got.Away || got.UpdatedAt == nil || *got.UpdatedAt != changed {
		t.Errorf("after a 304 away.json = %+v, want the last reading kept", got)
	}
	if !fetchedAtPattern.MatchString(got.FetchedAt) {
		t.Errorf("fetchedAt = %q, want an ISO time in UTC to the millisecond", got.FetchedAt)
	}
	if requests := p.server.PresenceRequests(); requests[0] != "" || requests[1] == "" {
		t.Errorf("If-None-Match values = %q, want none first and the ETag after", requests)
	}

	p.server.SetPresence(false, nil)
	waitFor(t, "the changed flag", func() bool {
		next, _ := p.reading(t)
		return !next.Away && next.UpdatedAt == nil
	})
	stop()

	raw, err := os.ReadFile(p.away)
	if err != nil || !strings.Contains(string(raw), `"updatedAt":null`) {
		t.Errorf("away.json = %q, %v; want updatedAt written as null", raw, err)
	}
	info, err := os.Stat(p.away)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Errorf("away.json mode = %v, want 0600", info.Mode().Perm())
	}
}

func TestPollerLeavesAwayJSONAsItWasWhenPresenceFails(t *testing.T) {
	p := newPollerRig(t)
	p.server.SetPresence(true, nil)
	stop := p.run(t)
	waitFor(t, "away.json", func() bool { _, ok := p.reading(t); return ok })

	// The presence loop asks one request at a time, so once Dash has refused
	// one, every reading taken before the outage is already in away.json.
	p.server.RefuseAnswerRoutes(http.StatusServiceUnavailable)
	waitFor(t, "a refused presence request", func() bool { return p.server.PresenceRefusals() >= 1 })
	before, _ := p.reading(t)
	waitFor(t, "more refused presence requests", func() bool { return p.server.PresenceRefusals() >= 4 })
	after, _ := p.reading(t)
	stop()

	if before != after {
		t.Errorf("away.json changed from %+v to %+v while Dash was down", before, after)
	}
}

func TestPollerWritesNoAwayJSONBeforeItHasAReading(t *testing.T) {
	p := newPollerRig(t)
	p.server.RefuseAnswerRoutes(http.StatusServiceUnavailable)
	stop := p.run(t)

	waitFor(t, "several presence attempts", func() bool { return p.server.PresenceRefusals() >= 3 })
	stop()

	if _, err := os.Stat(p.away); err == nil {
		t.Error("away.json written with no reading from Dash")
	}
}

func TestPollerSlowsToTheRejectedPaceWhenDashRefusesTheKeyAndRecovers(t *testing.T) {
	p := newPollerRig(t)
	p.poller.Timing.RejectedPoll = time.Second
	p.session(t, "s1")
	p.server.QueueAnswer(answerFor(firstQuestion, "s1"))
	p.server.RefuseAnswerRoutes(http.StatusForbidden)
	stop := p.run(t)

	waitFor(t, "the refusal to be reported", func() bool {
		return strings.Contains(p.out.String(), "Dash rejected the bench key, asking for answers again later")
	})
	time.Sleep(100 * time.Millisecond)
	if got := p.server.AnswerFetches(); got != 1 {
		t.Fatalf("asked %d times in 100ms after a refused key, want the slow re-ask", got)
	}

	p.server.RefuseAnswerRoutes(0)
	waitFor(t, "the acknowledgement once the key works", acknowledged(p))
	waitFor(t, "recovery to be reported", func() bool {
		return strings.Contains(p.out.String(), "asking Dash for answers works again")
	})
	stop()

	if got := strings.Count(p.out.String(), "Dash rejected the bench key, asking for answers"); got != 1 {
		t.Errorf("refusal reported %d times, want once:\n%s", got, p.out.String())
	}
}

func TestPollerReportsAFailingStreakOnceAndBacksOff(t *testing.T) {
	p := newPollerRig(t)
	p.poller.Timing.MinBackoff = 5 * time.Millisecond
	p.poller.Timing.MaxBackoff = 20 * time.Millisecond
	p.server.RefuseAnswerRoutes(503)
	stop := p.run(t)

	waitFor(t, "several attempts", func() bool { return p.server.AnswerFetches() >= 6 })
	stop()

	if got := strings.Count(p.out.String(), "could not ask Dash for answers"); got != 1 {
		t.Errorf("failure reported %d times, want once per streak:\n%s", got, p.out.String())
	}
}

func TestPollerStopsWhenTheContextEnds(t *testing.T) {
	p := newPollerRig(t)
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() {
		defer close(done)
		p.poller.Run(ctx)
	}()
	waitFor(t, "the first ask", func() bool { return p.server.AnswerFetches() >= 1 })

	cancel()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("Run() did not return after its context ended")
	}
}

func TestPollerAsksNothingWithoutTheClaimAndResumesWhenItHoldsIt(t *testing.T) {
	p := newPollerRig(t)
	holding := &mailbox.Holding{}
	p.poller.Holding = holding
	p.run(t)

	time.Sleep(100 * time.Millisecond)
	if got := p.server.AnswerFetches(); got != 0 {
		t.Fatalf("asked for answers %d times without the claim, want 0", got)
	}
	if got := p.server.PresenceRequests(); len(got) != 0 {
		t.Fatalf("asked for presence %d times without the claim, want 0", len(got))
	}

	holding.Set(true)
	waitFor(t, "answers to be asked for", func() bool { return p.server.AnswerFetches() >= 1 })
	waitFor(t, "presence to be asked for", func() bool { return len(p.server.PresenceRequests()) >= 1 })

	// A loop already past its claim check may finish the one request it began,
	// so each route may be asked at most once more after the claim is lost.
	holding.Set(false)
	answersBefore := p.server.AnswerFetches()
	presenceBefore := len(p.server.PresenceRequests())
	time.Sleep(100 * time.Millisecond)
	if got := p.server.AnswerFetches() - answersBefore; got > 1 {
		t.Errorf("answers asked %d more times after the claim was lost, want at most the one in flight", got)
	}
	if got := len(p.server.PresenceRequests()) - presenceBefore; got > 1 {
		t.Errorf("presence asked %d more times after the claim was lost, want at most the one in flight", got)
	}
}
