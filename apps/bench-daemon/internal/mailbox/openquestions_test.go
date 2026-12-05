package mailbox_test

import (
	"os"
	"path/filepath"
	"testing"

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
	questions := &mailbox.OpenQuestions{Path: path}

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
	want := `{"questionIds":["` + firstQuestion + `"],"pendingAckIds":["` + secondQuestion + `"]}`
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
	if err != nil || string(raw) != `{"questionIds":[],"pendingAckIds":[]}` {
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
