package mailbox_test

import (
	"encoding/json"
	"os"
	"os/user"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
)

type savedQuestions struct {
	QuestionIDs   []string `json:"questionIds"`
	PendingAckIDs []string `json:"pendingAckIds"`
}

func readSaved(t *testing.T, path string) savedQuestions {
	t.Helper()

	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("open questions file: %v", err)
	}
	var saved savedQuestions
	if err := json.Unmarshal(raw, &saved); err != nil {
		t.Fatalf("open questions file %q is not JSON: %v", raw, err)
	}
	return saved
}

func TestPollerRepeatsAnAcknowledgementBeforeFetchingAndKeepsItPendingOnDisk(t *testing.T) {
	p := newPollerRig(t)
	p.session(t, "s1")
	p.server.QueueAnswer(answerFor(firstQuestion, "s1"))
	p.server.RefuseAcknowledgements(503)
	p.questions.Open(firstQuestion)
	stop := p.run(t)

	waitFor(t, "the acknowledgement to be tried again", func() bool { return p.server.AcknowledgementAttempts() >= 3 })
	if got := p.server.AnswerFetches(); got != 1 {
		t.Errorf("fetched %d times while an acknowledgement was owed, want it repeated first and the one fetch only", got)
	}
	if diff := cmp.Diff(savedQuestions{QuestionIDs: []string{}, PendingAckIDs: []string{firstQuestion}}, readSaved(t, p.questions.Path)); diff != "" {
		t.Errorf("saved set while the acknowledgement fails (-want +got):\n%s", diff)
	}
	if !p.questions.Any() {
		t.Error("the set is empty while an acknowledgement is owed")
	}

	p.server.RefuseAcknowledgements(0)
	waitFor(t, "the acknowledgement", acknowledged(p))
	waitFor(t, "the set to empty", func() bool { return !p.questions.Any() })
	stop()

	if diff := cmp.Diff([]int{1}, p.server.FetchesAtEachAcknowledgement()); diff != "" {
		t.Errorf("fetches before each acknowledgement (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff(savedQuestions{QuestionIDs: []string{}, PendingAckIDs: []string{}}, readSaved(t, p.questions.Path)); diff != "" {
		t.Errorf("saved set after Dash took the acknowledgement (-want +got):\n%s", diff)
	}
}

func TestPollerAcknowledgesWhatIsPendingEvenWithNothingToFetchAndDropsIdsDashIgnored(t *testing.T) {
	p := newPollerRig(t)
	if err := os.MkdirAll(filepath.Dir(p.questions.Path), 0o755); err != nil {
		t.Fatal(err)
	}
	saved := `{"questionIds":[],"pendingAckIds":["` + firstQuestion + `","` + secondQuestion + `"]}`
	if err := os.WriteFile(p.questions.Path, []byte(saved), 0o600); err != nil {
		t.Fatal(err)
	}
	p.questions.Load()
	stop := p.run(t)

	waitFor(t, "the acknowledgement", acknowledged(p))
	waitFor(t, "the set to empty", func() bool { return !p.questions.Any() })
	stop()

	if diff := cmp.Diff([][]string{{firstQuestion, secondQuestion}}, p.server.AcknowledgedAnswers()); diff != "" {
		t.Errorf("acknowledgements, Dash holding no answer for either (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff(savedQuestions{QuestionIDs: []string{}, PendingAckIDs: []string{}}, readSaved(t, p.questions.Path)); diff != "" {
		t.Errorf("saved set after both were ignored (-want +got):\n%s", diff)
	}
}

func TestPollerResumesTheBusyPaceFromTheFileAfterARestart(t *testing.T) {
	first := newPollerRig(t)
	if err := os.MkdirAll(filepath.Dir(first.questions.Path), 0o755); err != nil {
		t.Fatal(err)
	}
	first.questions.Open(firstQuestion)
	if err := first.questions.Save(); err != nil {
		t.Fatal(err)
	}

	restarted := newPollerRig(t)
	restarted.poller.Timing.IdlePoll = time.Hour
	restarted.questions.Path = first.questions.Path
	restarted.questions.Load()
	restarted.run(t)

	waitFor(t, "frequent asking from the saved question", func() bool { return restarted.server.AnswerFetches() >= 8 })
}

func TestPollerClosesAQuestionTheAgentAnsweredItselfInTheSavedSet(t *testing.T) {
	r := newRig(t)
	questions := &mailbox.OpenQuestions{Path: filepath.Join(t.TempDir(), "relay-open-questions.json")}
	forwarder := r.forwarder()
	forwarder.Questions = questions

	r.server.SetMailboxAcceptsAnswers(true)
	r.writeQuestion(t, "s1", firstQuestion)
	stop := r.start(t, forwarder)
	waitFor(t, "the question to be saved", func() bool {
		return fileExists(questions.Path) && len(readSaved(t, questions.Path).QuestionIDs) == 1
	})

	r.write(t, "s1", "answer.json", `{"schemaVersion":"1.0","kind":"agent.answer","id":"x","emittedAt":"2026-12-04T10:00:00Z","payload":{"questionId":"`+firstQuestion+`"}}`)
	waitFor(t, "the agent's own answer to close it", func() bool { return len(readSaved(t, questions.Path).QuestionIDs) == 0 })
	stop()

	if got := readSaved(t, questions.Path).PendingAckIDs; len(got) != 0 {
		t.Errorf("pendingAckIds = %v, want none owed for an answer the agent gave itself", got)
	}
}

func TestForwarderSavesTheOpenQuestionBeforeItDeletesTheEnvelopeFile(t *testing.T) {
	r := newRig(t)
	questions := &mailbox.OpenQuestions{Path: filepath.Join(t.TempDir(), "relay-open-questions.json")}
	forwarder := r.forwarder()
	forwarder.Questions = questions

	path := r.writeQuestion(t, "s1", firstQuestion)
	stop := r.start(t, forwarder)
	waitFor(t, "the file to be deleted", func() bool { return !fileExists(path) })
	stop()

	if diff := cmp.Diff([]string{firstQuestion}, readSaved(t, questions.Path).QuestionIDs); diff != "" {
		t.Errorf("saved questions once the file was gone (-want +got):\n%s", diff)
	}
}

func TestForwarderReadsTheFileAgainWhenItTakesTheClaim(t *testing.T) {
	r := newRig(t)
	questions := &mailbox.OpenQuestions{Path: filepath.Join(t.TempDir(), "relay-open-questions.json")}
	saved := `{"questionIds":["` + secondQuestion + `"],"pendingAckIds":[]}`
	if err := os.WriteFile(questions.Path, []byte(saved), 0o600); err != nil {
		t.Fatal(err)
	}
	forwarder := r.forwarder()
	forwarder.Questions = questions

	r.start(t, forwarder)

	waitFor(t, "the saved question to be read", questions.Any)
}

func TestPollerLeavesAnAnswerUnacknowledgedWhenTheSessionFolderCannotBeChecked(t *testing.T) {
	if current, err := user.Current(); err == nil && current.Uid == "0" {
		t.Skip("permissions do not stop root")
	}

	p := newPollerRig(t)
	p.session(t, "s1")
	p.server.QueueAnswer(answerFor(firstQuestion, "s1"))
	p.questions.Open(firstQuestion)
	if err := os.Chmod(p.root, 0o000); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(p.root, 0o755) })
	stop := p.run(t)

	waitFor(t, "the failed check to be logged", func() bool {
		return strings.Contains(p.log.text(), "could not write the inbox file "+firstQuestion+".answer.json")
	})
	waitFor(t, "a second look at the answer", func() bool { return p.server.AnswerFetches() >= 3 })
	if strings.Contains(p.log.text(), "no mailbox folder") {
		t.Errorf("relay log = %q, want an unreadable folder not taken for a gone session", p.log.text())
	}
	if acks := p.server.AcknowledgedAnswers(); len(acks) != 0 {
		t.Fatalf("acknowledged %v for a session that could not be checked", acks)
	}
	if diff := cmp.Diff([]string(nil), p.questions.PendingAck()); diff != "" {
		t.Errorf("pending acknowledgements (-want +got):\n%s", diff)
	}

	if err := os.Chmod(p.root, 0o755); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "the acknowledgement once the folder can be checked", acknowledged(p))
	stop()

	if _, err := os.Stat(p.inboxFile("s1", firstQuestion)); err != nil {
		t.Errorf("answer file after the retry: %v", err)
	}
}

func TestPollerRetriesPresenceAtItsOwnIntervalWithoutBackingOff(t *testing.T) {
	p := newPollerRig(t)
	p.poller.Timing.MinBackoff = time.Hour
	p.poller.Timing.MaxBackoff = time.Hour
	p.server.RefuseAnswerRoutes(503)
	stop := p.run(t)

	waitFor(t, "several presence attempts despite an hour's backoff", func() bool { return p.server.PresenceRefusals() >= 4 })
	stop()

	if got := strings.Count(p.out.String(), "could not ask Dash for presence"); got != 1 {
		t.Errorf("presence failure reported %d times, want once per streak:\n%s", got, p.out.String())
	}
}
