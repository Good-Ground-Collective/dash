package mailbox_test

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
)

func TestOpenQuestionsLoadsWhatTheRelayKeepsAndTreatsAMissingOrDamagedFileAsEmpty(t *testing.T) {
	tests := []struct {
		name        string
		content     *string
		wantAny     bool
		wantPending []string
	}{
		{name: "missing file", wantAny: false},
		{name: "damaged file", content: ptr(`{"questionIds": [`), wantAny: false},
		{name: "no questionIds", content: ptr(`{"pendingAckIds":["` + firstQuestion + `"]}`), wantAny: false},
		{name: "an id that is not a UUID", content: ptr(`{"questionIds":["nope"],"pendingAckIds":[]}`), wantAny: false},
		{name: "file without pendingAckIds", content: ptr(`{"questionIds":["` + firstQuestion + `"]}`), wantAny: true},
		{
			name:        "only pending acknowledgements",
			content:     ptr(`{"questionIds":[],"pendingAckIds":["` + secondQuestion + `"]}`),
			wantAny:     true,
			wantPending: []string{secondQuestion},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "relay-open-questions.json")
			if tt.content != nil {
				if err := os.WriteFile(path, []byte(*tt.content), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			questions := &mailbox.OpenQuestions{Path: path}
			questions.Open(firstQuestion)

			questions.Load()

			if got := questions.Any(); got != tt.wantAny {
				t.Errorf("Any() = %v, want %v", got, tt.wantAny)
			}
			if diff := cmp.Diff(tt.wantPending, questions.PendingAck()); diff != "" {
				t.Errorf("PendingAck() (-want +got):\n%s", diff)
			}
		})
	}
}

func TestOpenQuestionsSavesOnlyWhatChangedAsTheRelaysFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state", "relay-open-questions.json")
	questions := &mailbox.OpenQuestions{Path: path, Now: fixedNow}

	if err := questions.Save(); err != nil {
		t.Fatal(err)
	}
	if fileExists(path) {
		t.Fatal("an unchanged set was saved")
	}

	questions.Open(firstQuestion)
	questions.Open(secondQuestion)
	questions.MoveToPendingAck(secondQuestion)
	if err := questions.Save(); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	want := `{"questionIds":["` + firstQuestion + `"],"pendingAckIds":["` + secondQuestion + `"],"openedAtMs":{"` + firstQuestion + `":` + fixedNowMs + `}}`
	if string(raw) != want {
		t.Errorf("file = %s, want %s", raw, want)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Errorf("mode = %v, want 0600", info.Mode().Perm())
	}

	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if err := questions.Save(); err != nil {
		t.Fatal(err)
	}
	if fileExists(path) {
		t.Error("a set already saved was written again")
	}

	questions.DropPendingAck([]string{secondQuestion})
	questions.Settle(firstQuestion)
	if err := questions.Save(); err != nil {
		t.Fatal(err)
	}
	raw, err = os.ReadFile(path)
	if err != nil || string(raw) != `{"questionIds":[],"pendingAckIds":[],"openedAtMs":{}}` {
		t.Errorf("file = %s, %v; want both sets empty", raw, err)
	}
}

func TestOpenQuestionsWakesOnlyWhenTheSetGoesFromEmptyToNot(t *testing.T) {
	questions := &mailbox.OpenQuestions{Path: filepath.Join(t.TempDir(), "q.json")}

	questions.Open(firstQuestion)
	select {
	case <-questions.Wake():
	default:
		t.Fatal("no wake when the first question opened")
	}

	questions.Open(secondQuestion)
	select {
	case <-questions.Wake():
		t.Error("woke for a second question")
	default:
	}
}

func ptr[T any](v T) *T { return &v }

const fixedNowMs = "1796385600000"

func fixedNow() time.Time { return time.UnixMilli(1796385600000) }

func TestOpenQuestionsExpireDropsOnlyTheQuestionsOpenPastTheAwaitTimeoutAndMargin(t *testing.T) {
	now := fixedNow()
	questions := &mailbox.OpenQuestions{Path: filepath.Join(t.TempDir(), "relay-open-questions.json"), Now: func() time.Time { return now }}
	questions.Open(firstQuestion)
	now = now.Add(30 * time.Minute)
	questions.Open(secondQuestion)

	now = now.Add(time.Hour - 30*time.Minute + 5*time.Minute)
	if got := questions.Expire(); len(got) != 0 {
		t.Fatalf("Expire() = %v at exactly the timeout plus margin, want nothing yet", got)
	}

	now = now.Add(time.Second)
	if diff := cmp.Diff([]string{firstQuestion}, questions.Expire()); diff != "" {
		t.Errorf("Expire() (-want +got):\n%s", diff)
	}
	if !questions.Any() {
		t.Error("Any() = false, want the newer question still open")
	}

	now = now.Add(time.Hour)
	if diff := cmp.Diff([]string{secondQuestion}, questions.Expire()); diff != "" {
		t.Errorf("Expire() (-want +got):\n%s", diff)
	}
	if questions.Any() {
		t.Error("Any() = true after every question expired")
	}
}

func TestOpenQuestionsKeepsWhenAQuestionOpenedAcrossARestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "relay-open-questions.json")
	now := fixedNow()
	first := &mailbox.OpenQuestions{Path: path, Now: func() time.Time { return now }}
	first.Open(firstQuestion)
	if err := first.Save(); err != nil {
		t.Fatal(err)
	}

	now = now.Add(2 * time.Hour)
	restarted := &mailbox.OpenQuestions{Path: path, Now: func() time.Time { return now }}
	restarted.Load()

	if diff := cmp.Diff([]string{firstQuestion}, restarted.Expire()); diff != "" {
		t.Errorf("Expire() after a restart (-want +got):\n%s", diff)
	}
}

func TestOpenQuestionsTreatsAQuestionWithNoTimestampAsOpenedWhenLoaded(t *testing.T) {
	path := filepath.Join(t.TempDir(), "relay-open-questions.json")
	if err := os.WriteFile(path, []byte(`{"questionIds":["`+firstQuestion+`"],"pendingAckIds":[]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	now := fixedNow()
	questions := &mailbox.OpenQuestions{Path: path, Now: func() time.Time { return now }}

	questions.Load()
	now = now.Add(time.Hour)
	if got := questions.Expire(); len(got) != 0 {
		t.Errorf("Expire() = %v an hour after loading, want nothing", got)
	}

	now = now.Add(5*time.Minute + time.Second)
	if diff := cmp.Diff([]string{firstQuestion}, questions.Expire()); diff != "" {
		t.Errorf("Expire() (-want +got):\n%s", diff)
	}
}

func TestOpenQuestionsSavesTheLoadTimeOfAQuestionWithNoTimestampSoAReloadKeepsIt(t *testing.T) {
	path := filepath.Join(t.TempDir(), "relay-open-questions.json")
	if err := os.WriteFile(path, []byte(`{"questionIds":["`+firstQuestion+`"],"pendingAckIds":[]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	now := fixedNow()
	questions := &mailbox.OpenQuestions{Path: path, Now: func() time.Time { return now }}
	questions.Load()
	if err := questions.Save(); err != nil {
		t.Fatal(err)
	}

	now = now.Add(2 * time.Hour)
	reloaded := &mailbox.OpenQuestions{Path: path, Now: func() time.Time { return now }}
	reloaded.Load()

	if diff := cmp.Diff([]string{firstQuestion}, reloaded.Expire()); diff != "" {
		t.Errorf("Expire() after a reload (-want +got):\n%s", diff)
	}
}

func TestOpenQuestionsIgnoresALateOpenOfAQuestionSettledInThisProcess(t *testing.T) {
	tests := []struct {
		name   string
		settle func(*mailbox.OpenQuestions)
	}{
		{"answer written", func(q *mailbox.OpenQuestions) { q.MoveToPendingAck(firstQuestion) }},
		{"agent answered", func(q *mailbox.OpenQuestions) { q.Settle(firstQuestion) }},
		{"acknowledgement confirmed", func(q *mailbox.OpenQuestions) {
			q.MoveToPendingAck(firstQuestion)
			q.DropPendingAck([]string{firstQuestion})
		}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			questions := &mailbox.OpenQuestions{Path: filepath.Join(t.TempDir(), "relay-open-questions.json")}
			tt.settle(questions)
			questions.DropPendingAck([]string{firstQuestion})

			questions.Open(firstQuestion)
			questions.Load()
			questions.Open(firstQuestion)

			if questions.Any() {
				t.Errorf("Any() = true, want the settled question to stay closed")
			}
		})
	}
}

func TestOpenQuestionsDoesNotOpenAQuestionStillPendingAcknowledgement(t *testing.T) {
	path := filepath.Join(t.TempDir(), "relay-open-questions.json")
	if err := os.WriteFile(path, []byte(`{"questionIds":[],"pendingAckIds":["`+firstQuestion+`"]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	questions := &mailbox.OpenQuestions{Path: path}
	questions.Load()

	questions.Open(firstQuestion)
	questions.DropPendingAck([]string{firstQuestion})

	if questions.Any() {
		t.Errorf("Any() = true, want the pending question not to have opened")
	}
}

func TestOpenQuestionsForgetsTheOldestSettledQuestionsBeyondItsBound(t *testing.T) {
	questions := &mailbox.OpenQuestions{Path: filepath.Join(t.TempDir(), "relay-open-questions.json"), Now: fixedNow}
	id := func(n int) string { return fmt.Sprintf("00000000-0000-4000-8000-%012d", n) }
	const bound = 1024
	for n := 0; n <= bound; n++ {
		questions.Settle(id(n))
	}

	questions.Open(id(0))
	questions.Open(id(1))

	if err := questions.Save(); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(questions.Path)
	if err != nil {
		t.Fatal(err)
	}
	want := `{"questionIds":["` + id(0) + `"],"pendingAckIds":[],"openedAtMs":{"` + id(0) + `":` + fixedNowMs + `}}`
	if string(raw) != want {
		t.Errorf("file = %s, want %s (only the evicted id opens)", raw, want)
	}
}
