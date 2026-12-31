package mailbox_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	refusedQuestion = "6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f"
	refusedSession  = "s1"
)

func sessionQuestion(extra string) string {
	return fmt.Sprintf(`{"schemaVersion":"1.0","kind":"agent.question","id":%q,"payload":{"sessionId":%q%s}}`, refusedQuestion, refusedSession, extra)
}

func (r *rig) answerFile() string {
	return filepath.Join(r.root, refusedSession, "inbox", refusedQuestion+".answer.json")
}

func (r *rig) refusal(t *testing.T) standards.AgentAnswerV1 {
	t.Helper()
	waitFor(t, "the refusal to be written", func() bool { return fileExists(r.answerFile()) })

	raw, err := os.ReadFile(r.answerFile())
	if err != nil {
		t.Fatal(err)
	}
	var answer standards.AgentAnswerV1
	if err := json.Unmarshal(raw, &answer); err != nil {
		t.Fatalf("the inbox file %s is not an agent.answer: %v", raw, err)
	}
	return answer
}

func TestForwarderWritesNoRefusalForIDInUse(t *testing.T) {
	r := newRig(t)
	r.server.ClaimMailboxID("dash_bench_OTHER", refusedQuestion)
	path := r.write(t, refusedSession, refusedQuestion+".json", sessionQuestion(""))
	r.start(t, r.forwarder())

	waitFor(t, "the refused file to be deleted", func() bool { return !fileExists(path) })

	if fileExists(r.answerFile()) {
		t.Error("a refusal was written for id-in-use, which a question open under another key can cause")
	}
	if got := r.log.text(); !strings.Contains(got, "id-in-use") {
		t.Errorf("relay log = %q, want it to log the id-in-use refusal", got)
	}
}

func TestForwarderNeverReplacesAnAnswerAlreadyInTheInbox(t *testing.T) {
	r := newRig(t)
	r.server.RefuseMailboxID(refusedQuestion, "malformed")
	if err := os.MkdirAll(filepath.Dir(r.answerFile()), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(r.answerFile(), []byte(`{"answered":true}`), 0o600); err != nil {
		t.Fatal(err)
	}
	path := r.write(t, refusedSession, refusedQuestion+".json", sessionQuestion(""))
	r.start(t, r.forwarder())

	waitFor(t, "the refused file to be deleted", func() bool { return !fileExists(path) })

	got, err := os.ReadFile(r.answerFile())
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != `{"answered":true}` {
		t.Errorf("answer file = %s, want it left as it was", got)
	}
}

func TestForwarderLogsAndDeletesTheFileWhenTheRefusalCannotBeWritten(t *testing.T) {
	r := newRig(t)
	r.server.RefuseMailboxID(refusedQuestion, "malformed")
	path := r.write(t, refusedSession, refusedQuestion+".json", sessionQuestion(""))
	if err := os.WriteFile(filepath.Join(r.root, refusedSession, "inbox"), []byte("not a folder"), 0o600); err != nil {
		t.Fatal(err)
	}
	r.start(t, r.forwarder())

	waitFor(t, "the refused file to be deleted", func() bool { return !fileExists(path) })

	if got := r.log.text(); !strings.Contains(got, "was refused") {
		t.Errorf("relay log = %q, want it to log the refusal that could not be written", got)
	}
}

func TestForwarderAnswersALoneOversizedQuestionAsTooLarge(t *testing.T) {
	r := newRigWithBodyLimit(t, 2000)
	path := r.write(t, refusedSession, refusedQuestion+".json", sessionQuestion(`,"text":"`+strings.Repeat("x", 5000)+`"`))
	r.start(t, r.forwarder())

	answer := r.refusal(t)

	want := []standards.AgentAnswerV1PayloadIssuesElem{{Message: "too-large"}}
	if diff := cmp.Diff(want, answer.Payload.Issues); diff != "" {
		t.Errorf("issues mismatch (-want +got):\n%s", diff)
	}
	waitFor(t, "the oversized file to be set aside", func() bool { return !fileExists(path) })
}

func TestForwarderLeavesARecordOfALoneOversizedReport(t *testing.T) {
	r := newRigWithBodyLimit(t, 2000)
	path := r.write(t, refusedSession, refusedNoteID+".json",
		`{"kind":"agent.report","id":"`+refusedNoteID+`","payload":{"details":"`+strings.Repeat("x", 5000)+`"}}`)
	r.start(t, r.forwarder())

	waitFor(t, "the oversized file to be set aside", func() bool { return !fileExists(path) })

	raw, err := os.ReadFile(filepath.Join(r.root, refusedSession, "notes", "."+refusedNoteID+".refused.json"))
	if err != nil {
		t.Fatalf("the refusal record was not written: %v", err)
	}
	want := `{"noteId":"` + refusedNoteID + `","reason":"too-large","issues":["too-large"]}`
	if string(raw) != want {
		t.Errorf("refusal record = %s, want %s", raw, want)
	}
}

func TestForwarderRefusesAQuestionNamingAnArtifactItRejected(t *testing.T) {
	r := newRig(t)
	r.server.RefuseArtifactUploads(http.StatusUnprocessableEntity, "too-large")
	hash := r.writeContent(t, refusedSession, "# hi")
	r.write(t, refusedSession, "a-1.json", artifactEnvelope("a-1", artifactOne, 1, refusedSession, hash))
	path := r.write(t, refusedSession, refusedQuestion+".json", sessionQuestion(`,"artifacts":[{"artifactId":"`+artifactOne+`"}]`))
	r.start(t, r.contentForwarder())

	answer := r.refusal(t)

	want := []standards.AgentAnswerV1PayloadIssuesElem{{Path: "payload.artifacts.0.artifactId", Message: "The artifact will never arrive."}}
	if diff := cmp.Diff(want, answer.Payload.Issues); diff != "" {
		t.Errorf("issues mismatch (-want +got):\n%s", diff)
	}
	waitFor(t, "the question to be set aside", func() bool { return !fileExists(path) })
	if got := r.server.MailboxQuestions(); len(got) != 0 {
		t.Errorf("Dash stored %v, want the refused question never posted", got)
	}
}

func TestForwarderStopsRefusingAfterTheAgentPublishesACorrectedArtifact(t *testing.T) {
	r := newRig(t)
	r.server.RefuseArtifactUploads(http.StatusUnprocessableEntity, "too-large")
	bad := r.writeContent(t, refusedSession, "# too big")
	rejected := r.write(t, refusedSession, "a-1.json", artifactEnvelope("a-1", artifactOne, 1, refusedSession, bad))
	r.start(t, r.contentForwarder())
	waitFor(t, "the first version to be rejected", func() bool { return !fileExists(rejected) })

	r.server.RefuseArtifactUploads(0, "")
	good := r.writeContent(t, refusedSession, "# fixed")
	r.write(t, refusedSession, "a-2.json", artifactEnvelope("a-2", artifactOne, 2, refusedSession, good))
	waitFor(t, "the corrected version to be taken", func() bool { return len(r.server.MailboxArtifacts()) == 1 })
	r.write(t, refusedSession, refusedQuestion+".json", sessionQuestion(`,"artifacts":[{"artifactId":"`+artifactOne+`"}]`))

	waitFor(t, "the question to be sent", func() bool { return len(r.server.MailboxQuestions()) == 1 })
	if fileExists(r.answerFile()) {
		t.Error("the question was refused although the artifact was published again")
	}
}

func TestForwarderSendsAQuestionWhoseArtifactDashHoldsAnEarlierVersionOf(t *testing.T) {
	r := newRig(t)
	good := r.writeContent(t, refusedSession, "# first")
	r.write(t, refusedSession, "a-1.json", artifactEnvelope("a-1", artifactOne, 1, refusedSession, good))
	r.start(t, r.contentForwarder())
	waitFor(t, "the first version to be taken", func() bool { return len(r.server.MailboxArtifacts()) == 1 })

	r.server.RefuseArtifactUploads(http.StatusUnprocessableEntity, "too-large")
	bad := r.writeContent(t, refusedSession, "# second, too big")
	rejected := r.write(t, refusedSession, "a-2.json", artifactEnvelope("a-2", artifactOne, 2, refusedSession, bad))
	waitFor(t, "the second version to be rejected", func() bool { return !fileExists(rejected) })
	r.write(t, refusedSession, refusedQuestion+".json", sessionQuestion(`,"artifacts":[{"artifactId":"`+artifactOne+`"}]`))

	waitFor(t, "the question to be sent", func() bool { return len(r.server.MailboxQuestions()) == 1 })
	if fileExists(r.answerFile()) {
		t.Error("the question was refused although Dash holds an accepted version of its artifact")
	}
}

func TestForwarderDoesNotRefuseForAnotherArtifactDashSaysIsMissing(t *testing.T) {
	r := newRig(t)
	good := r.writeContent(t, refusedSession, "# first")
	r.write(t, refusedSession, "a-1.json", artifactEnvelope("a-1", artifactOne, 1, refusedSession, good))
	r.start(t, r.contentForwarder())
	waitFor(t, "the first version to be taken", func() bool { return len(r.server.MailboxArtifacts()) == 1 })

	r.server.RefuseArtifactUploads(http.StatusUnprocessableEntity, "too-large")
	bad := r.writeContent(t, refusedSession, "# second, too big")
	rejected := r.write(t, refusedSession, "a-2.json", artifactEnvelope("a-2", artifactOne, 2, refusedSession, bad))
	waitFor(t, "the second version to be rejected", func() bool { return !fileExists(rejected) })
	path := r.write(t, refusedSession, refusedQuestion+".json", sessionQuestion(`,"artifacts":[{"artifactId":"`+artifactOne+`"},{"artifactId":"`+artifactTwo+`"}]`))

	waitFor(t, "Dash to answer 409 for the other artifact", func() bool { return r.server.MailboxUnarrived() > 1 })
	if fileExists(r.answerFile()) || !fileExists(path) {
		t.Error("the question was refused although only the other artifact is missing and it may still arrive")
	}
}

func TestForwarderSendsNothingWhenEveryEnvelopeInABatchWasRejectedHere(t *testing.T) {
	r := newRig(t)
	r.server.RefuseArtifactUploads(http.StatusUnprocessableEntity, "too-large")
	bad := r.writeContent(t, refusedSession, "# too big")
	rejected := r.write(t, refusedSession, "a-1.json", artifactEnvelope("a-1", artifactOne, 1, refusedSession, bad))
	r.start(t, r.contentForwarder())

	waitFor(t, "the artifact to be rejected", func() bool { return !fileExists(rejected) })
	question := r.writeQuestion(t, "s2", firstQuestion)
	waitFor(t, "a later question to be delivered", func() bool { return !fileExists(question) })
	if got := r.server.MailboxRequests(); got != 1 {
		t.Errorf("Dash got %d mailbox requests, want only the later question's, none for the emptied batch", got)
	}
}

func TestForwarderDeliversAnotherSessionAndDropsTheFileWhoseInboxCannotBeWritten(t *testing.T) {
	r := newRig(t)
	r.server.RefuseMailboxID(refusedQuestion, "malformed")
	stuck := r.write(t, refusedSession, refusedQuestion+".json", sessionQuestion(""))
	if err := os.WriteFile(filepath.Join(r.root, refusedSession, "inbox"), []byte("not a folder"), 0o600); err != nil {
		t.Fatal(err)
	}
	other := r.writeQuestion(t, "s2", firstQuestion)
	r.start(t, r.forwarder())

	waitFor(t, "the other session's question to be delivered", func() bool { return !fileExists(other) })

	waitFor(t, "the question whose refusal cannot be written to be deleted", func() bool { return !fileExists(stuck) })
	if got := r.server.MailboxQuestions(); !slices.Contains(got, firstQuestion) {
		t.Errorf("Dash stored %v, want it to hold %s from the other session", got, firstQuestion)
	}
}
