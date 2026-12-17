package mailbox_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
)

const (
	sharedStateFixture = "../../../../packages/standards/fixtures/mailbox/relay-open-questions.json"
	secondArtifactKey  = "3e9c5d6b-8f40-4b1d-8c5a-607f8e9dab14.v1"
)

var firstArtifactKey = mailbox.VerdictKey(artifactOne, 2)

type movableClock struct{ now time.Time }

func (c *movableClock) Now() time.Time { return c.now }

func newAwaitingQuestions(t *testing.T) (*mailbox.OpenQuestions, *movableClock) {
	t.Helper()

	clock := &movableClock{now: fixedNow()}
	return &mailbox.OpenQuestions{Path: filepath.Join(t.TempDir(), "relay-open-questions.json"), Now: clock.Now}, clock
}

func readStateFile(t *testing.T, path string) map[string]any {
	t.Helper()

	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var state map[string]any
	if err := json.Unmarshal(raw, &state); err != nil {
		t.Fatalf("state file %s is not JSON: %v", raw, err)
	}
	return state
}

func TestOpenQuestionsHoldsAnArtifactAwaitingItsVerdictForTwoMinutes(t *testing.T) {
	questions, clock := newAwaitingQuestions(t)

	questions.AwaitVerdict(firstArtifactKey)
	if !questions.Any() {
		t.Fatal("Any() = false, want an artifact awaiting its verdict to count")
	}

	clock.now = clock.now.Add(2 * time.Minute)
	if got := questions.Expire(); len(got) != 0 {
		t.Fatalf("Expire() = %v, want no question ids", got)
	}
	if !questions.Any() {
		t.Error("Any() = false at exactly two minutes, want the artifact still awaited")
	}

	clock.now = clock.now.Add(time.Second)
	if got := questions.Expire(); len(got) != 0 {
		t.Fatalf("Expire() = %v, want no question ids", got)
	}
	if questions.Any() {
		t.Error("Any() = true after two minutes, want the wait over")
	}
}

func TestOpenQuestionsKeepsTheFirstTimeAnArtifactWasAwaited(t *testing.T) {
	questions, clock := newAwaitingQuestions(t)
	questions.AwaitVerdict(firstArtifactKey)

	clock.now = clock.now.Add(time.Minute + 30*time.Second)
	questions.AwaitVerdict(firstArtifactKey)
	clock.now = clock.now.Add(time.Minute)
	questions.Expire()

	if questions.Any() {
		t.Error("Any() = true, want the second AwaitVerdict not to restart the two minutes")
	}
}

func TestOpenQuestionsEndsTheWaitWhenTheVerdictArrivesAndIgnoresALateAwait(t *testing.T) {
	questions, _ := newAwaitingQuestions(t)
	questions.AwaitVerdict(firstArtifactKey)

	questions.VerdictArrived(firstArtifactKey)
	if questions.Any() {
		t.Fatal("Any() = true after the verdict arrived")
	}

	questions.AwaitVerdict(firstArtifactKey)
	if questions.Any() {
		t.Error("Any() = true, want a late delivery of the artifact not to await a verdict that was handled")
	}
}

func TestOpenQuestionsIgnoresAVerdictArrivingForAnArtifactNotAwaited(t *testing.T) {
	questions, _ := newAwaitingQuestions(t)
	questions.AwaitVerdict(firstArtifactKey)

	questions.VerdictArrived(secondArtifactKey)

	if !questions.Any() {
		t.Error("Any() = false, want the other artifact still awaited")
	}
}

func TestOpenQuestionsWakesWhenAnArtifactIsFirstAwaited(t *testing.T) {
	questions, _ := newAwaitingQuestions(t)

	questions.AwaitVerdict(firstArtifactKey)

	select {
	case <-questions.Wake():
	case <-time.After(time.Second):
		t.Error("Wake() received nothing after the first artifact was awaited")
	}
}

func TestOpenQuestionsKeepsAwaitedArtifactsAcrossARestart(t *testing.T) {
	questions, clock := newAwaitingQuestions(t)
	questions.AwaitVerdict(firstArtifactKey)
	if err := questions.Save(); err != nil {
		t.Fatal(err)
	}

	restarted := &mailbox.OpenQuestions{Path: questions.Path, Now: clock.Now}
	restarted.Load()

	if !restarted.Any() {
		t.Fatal("Any() = false after a restart, want the artifact still awaited")
	}
	want := map[string]any{firstArtifactKey: float64(fixedNow().UnixMilli())}
	if diff := cmp.Diff(want, readStateFile(t, questions.Path)["awaitingVerdicts"]); diff != "" {
		t.Errorf("awaitingVerdicts (-want +got):\n%s", diff)
	}

	restarted.VerdictArrived(firstArtifactKey)
	if err := restarted.Save(); err != nil {
		t.Fatal(err)
	}
	if _, present := readStateFile(t, questions.Path)["awaitingVerdicts"]; present {
		t.Error("awaitingVerdicts is still in the file after the verdict arrived, want it left out")
	}
}

func TestOpenQuestionsSkipsAVerdictKeyThatIsNotAnArtifactVersionAndKeepsTheRest(t *testing.T) {
	path := filepath.Join(t.TempDir(), "relay-open-questions.json")
	content := `{"questionIds":["` + firstQuestion + `"],"pendingAckIds":["` + secondQuestion + `"],"awaitingVerdicts":{"not-an-artifact.v1":1796385600000}}`
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	questions := &mailbox.OpenQuestions{Path: path, Now: fixedNow}

	questions.Load()

	if !questions.Any() {
		t.Error("Any() = false, want the question and acknowledgement of the file kept")
	}
	if diff := cmp.Diff([]string{secondQuestion}, questions.PendingAck()); diff != "" {
		t.Errorf("PendingAck() (-want +got):\n%s", diff)
	}
	questions.MoveToPendingAck(firstQuestion)
	questions.DropPendingAck([]string{firstQuestion, secondQuestion})
	if questions.Any() {
		t.Error("Any() = true, want the skipped verdict key not to be awaited")
	}
}

func TestOpenQuestionsAwaitsAnArtifactAgainAfterDashRefusedIt(t *testing.T) {
	questions, _ := newAwaitingQuestions(t)
	questions.AwaitVerdict(firstArtifactKey)

	questions.ArtifactRefused(firstArtifactKey)
	if questions.Any() {
		t.Fatal("Any() = true after the artifact was refused")
	}

	questions.AwaitVerdict(firstArtifactKey)
	if !questions.Any() {
		t.Error("Any() = false, want the same version awaited once it is published again and taken")
	}
}

func TestOpenQuestionsReadsAndWritesTheStateFileTheRelayKeeps(t *testing.T) {
	fixture, err := os.ReadFile(sharedStateFixture)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "relay-open-questions.json")
	if err := os.WriteFile(path, fixture, 0o600); err != nil {
		t.Fatal(err)
	}
	questions := &mailbox.OpenQuestions{Path: path, Now: fixedNow}
	questions.Load()

	if diff := cmp.Diff([]string{secondQuestion}, questions.PendingAck()); diff != "" {
		t.Errorf("PendingAck() (-want +got):\n%s", diff)
	}
	if got := questions.Expire(); len(got) != 0 {
		t.Errorf("Expire() = %v, want the question to stay open", got)
	}
	if err := questions.Save(); err != nil {
		t.Fatal(err)
	}

	want := map[string]any{
		"questionIds":      []any{firstQuestion},
		"pendingAckIds":    []any{secondQuestion},
		"openedAtMs":       map[string]any{firstQuestion: float64(1796385000000)},
		"awaitingVerdicts": map[string]any{firstArtifactKey: float64(1796385540000)},
	}
	if diff := cmp.Diff(want, readStateFile(t, path)); diff != "" {
		t.Errorf("state file after expiring the verdict awaited for three minutes (-want +got):\n%s", diff)
	}
}

func TestPollerAsksQuicklyWhileAnArtifactAwaitsItsVerdict(t *testing.T) {
	p := newPollerRig(t)
	p.poller.Timing.BusyPoll = 2 * time.Millisecond
	p.poller.Timing.IdlePoll = time.Hour
	p.run(t)

	waitFor(t, "the first ask", func() bool { return p.server.AnswerFetches() >= 1 })
	time.Sleep(100 * time.Millisecond)
	if got := p.server.AnswerFetches(); got != 1 {
		t.Fatalf("asked %d times at an hour's idle pace, want 1", got)
	}

	p.questions.AwaitVerdict(firstArtifactKey)
	waitFor(t, "frequent asking", func() bool { return p.server.AnswerFetches() >= 8 })
}

func TestPollerEndsTheWaitWhenTheVerdictIsWritten(t *testing.T) {
	p := newPollerRig(t)
	p.session(t, "s1")
	p.questions.AwaitVerdict(firstArtifactKey)
	p.server.QueueInboxItem("s1", artifactOne+".v2.status.json", acceptedStatusFor("s1"))
	p.run(t)

	waitFor(t, "the wait to end", func() bool { return !p.questions.Any() })
}

func TestPollerEndsTheWaitWhenTheVerdictIsForASessionWithNoFolder(t *testing.T) {
	p := newPollerRig(t)
	p.questions.AwaitVerdict(firstArtifactKey)
	p.server.QueueInboxItem("gone", artifactOne+".v2.status.json", acceptedStatusFor("gone"))
	p.run(t)

	waitFor(t, "the wait to end", func() bool { return !p.questions.Any() })
}

func TestPollerStillWritesAVerdictThatArrivesAfterTheWaitEnded(t *testing.T) {
	p := newPollerRig(t)
	p.session(t, "s1")
	clock := &movableClock{now: time.Now()}
	p.questions.Now = clock.Now
	p.questions.AwaitVerdict(firstArtifactKey)
	clock.now = clock.now.Add(3 * time.Minute)
	p.questions.Expire()
	p.server.QueueInboxItem("s1", artifactOne+".v2.status.json", acceptedStatusFor("s1"))
	p.run(t)

	waitFor(t, "the verdict to be acknowledged", acknowledged(p))

	if got, err := os.ReadFile(filepath.Join(p.root, "s1", "inbox", artifactOne+".v2.status.json")); err != nil || string(got) != acceptedStatusFor("s1") {
		t.Errorf("inbox status = %q, %v; want the verdict written after the wait ended", got, err)
	}
}

func TestPollerDoesNotAwaitAVerdictItAlreadyHandled(t *testing.T) {
	p := newPollerRig(t)
	p.session(t, "s1")
	p.server.QueueInboxItem("s1", artifactOne+".v2.status.json", acceptedStatusFor("s1"))
	p.run(t)
	waitFor(t, "the poller to finish with the verdict", func() bool { return acknowledged(p)() && !p.questions.Any() })

	p.questions.AwaitVerdict(firstArtifactKey)

	if p.questions.Any() {
		t.Error("Any() = true, want a delivery recorded after its verdict to be ignored")
	}
}
