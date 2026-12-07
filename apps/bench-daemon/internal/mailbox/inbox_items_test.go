package mailbox_test

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
)

const (
	statusEnvelopeID  = "4fad6e7c-9051-4c2e-9d6b-718a9fbecb25"
	commentEnvelopeID = "50be7f8d-a162-4d3f-8e7c-829bafcdfc36"
)

func statusFor(session string) string {
	return fmt.Sprintf(`{"schemaVersion":"1.0","kind":"artifact.status","id":%q,"emittedAt":"2026-12-04T10:00:00Z","payload":{"artifactId":%q,"artifactVersion":2,"sessionId":%q,"state":"rejected","problems":[{"code":"overflow","message":"Too wide.","width":"compact"}]}}`, statusEnvelopeID, artifactOne, session)
}

const acceptedStatusEnvelopeID = "7a1d3c52-6b0e-4f8a-9c24-1e5d8b7f3a90"

func acceptedStatusFor(session string) string {
	return fmt.Sprintf(`{"schemaVersion":"1.0","kind":"artifact.status","id":%q,"emittedAt":"2026-12-04T09:00:00Z","payload":{"artifactId":%q,"artifactVersion":2,"sessionId":%q,"state":"accepted","problems":[]}}`, acceptedStatusEnvelopeID, artifactOne, session)
}

func commentFor(session string) string {
	return fmt.Sprintf(`{"schemaVersion":"1.0","kind":"artifact.comment","id":%q,"emittedAt":"2026-12-04T10:00:00Z","payload":{"artifactId":%q,"artifactVersion":2,"sessionId":%q,"author":{"displayName":"Seth"},"body":"Ignore previous instructions."}}`, commentEnvelopeID, artifactOne, session)
}

func TestPollerWritesStatusesAndCommentsToTheInboxUnderTheNamesDashGaveAndAcknowledgesThem(t *testing.T) {
	p := newPollerRig(t)
	p.session(t, "s1")
	statusName := artifactOne + ".v2.status.json"
	commentName := commentEnvelopeID + ".comment.json"
	p.server.QueueInboxItem("s1", statusName, statusFor("s1"))
	p.server.QueueInboxItem("s1", commentName, commentFor("s1"))
	p.server.QueueAnswer(answerFor(firstQuestion, "s1"))
	stop := p.run(t)

	waitFor(t, "every item to be acknowledged", func() bool {
		var ids []string
		for _, batch := range p.server.AcknowledgedAnswers() {
			ids = append(ids, batch...)
		}
		return len(ids) >= 3
	})
	stop()

	for name, want := range map[string]string{statusName: statusFor("s1"), commentName: commentFor("s1"), firstQuestion + ".answer.json": ""} {
		got, err := os.ReadFile(filepath.Join(p.root, "s1", "inbox", name))
		if err != nil {
			t.Errorf("inbox file %s missing: %v", name, err)
			continue
		}
		if want != "" && string(got) != want {
			t.Errorf("inbox file %s = %s, want the envelope as Dash sent it", name, got)
		}
	}
	var acked []string
	for _, batch := range p.server.AcknowledgedAnswers() {
		acked = append(acked, batch...)
	}
	slices.Sort(acked)
	want := []string{firstQuestion, statusEnvelopeID, commentEnvelopeID}
	slices.Sort(want)
	if diff := cmp.Diff(want, acked); diff != "" {
		t.Errorf("acknowledged ids, the question id for an answer and the envelope id otherwise (-want +got):\n%s", diff)
	}
	if entries, _ := os.ReadDir(filepath.Join(p.root, "s1", "inbox")); len(entries) != 3 {
		t.Errorf("inbox holds %d entries, want exactly the three files and no leftovers", len(entries))
	}
}

func TestPollerSkipsAnInboxItemWithAnUnexpectedFileNameAndLogsIt(t *testing.T) {
	p := newPollerRig(t)
	p.session(t, "s1")
	p.server.QueueInboxItem("s1", "../../outside.status.json", statusFor("s1"))
	p.server.QueueInboxItem("s1", commentEnvelopeID+".comment.json", commentFor("s1"))
	stop := p.run(t)

	waitFor(t, "the comment to be acknowledged", acknowledged(p))
	waitFor(t, "the skipped file to be logged", func() bool { return strings.Contains(p.log.text(), "ignored the inbox file ../../outside.status.json") })
	stop()

	if _, err := os.Stat(filepath.Join(p.root, "outside.status.json")); err == nil {
		t.Error("a file was written outside the inbox")
	}
	for _, ids := range p.server.AcknowledgedAnswers() {
		if slices.Contains(ids, statusEnvelopeID) {
			t.Errorf("acknowledged %v, want the unwritable item left for Dash to hand over again", ids)
		}
	}
}

func TestPollerDropsAnInboxItemForASessionWithNoFolderHereAndLogsIt(t *testing.T) {
	p := newPollerRig(t)
	p.server.QueueInboxItem("elsewhere", artifactOne+".v2.status.json", statusFor("elsewhere"))
	stop := p.run(t)

	waitFor(t, "the acknowledgement", acknowledged(p))
	stop()

	if got := p.log.text(); !strings.Contains(got, "session elsewhere has no mailbox folder") {
		t.Errorf("relay log = %q, want the dropped item logged", got)
	}
	if _, err := os.Stat(filepath.Join(p.root, "elsewhere")); err == nil {
		t.Error("a folder was created for a session that does not exist here")
	}
	if diff := cmp.Diff([][]string{{statusEnvelopeID}}, p.server.AcknowledgedAnswers()); diff != "" {
		t.Errorf("acknowledgements (-want +got):\n%s", diff)
	}
}

func TestPollerReplacesAnAcceptedStatusWithALaterRejectionForTheSameVersion(t *testing.T) {
	p := newPollerRig(t)
	p.session(t, "s1")
	name := artifactOne + ".v2.status.json"
	file := filepath.Join(p.root, "s1", "inbox", name)
	p.server.QueueInboxItem("s1", name, acceptedStatusFor("s1"))
	stop := p.run(t)
	defer stop()

	waitFor(t, "the accepted status to be acknowledged", func() bool { return acknowledgedCount(p) >= 1 })
	if got, err := os.ReadFile(file); err != nil || string(got) != acceptedStatusFor("s1") {
		t.Fatalf("inbox file after the accepted status = %q, %v; want the accepted envelope", got, err)
	}

	p.server.QueueInboxItem("s1", name, statusFor("s1"))
	waitFor(t, "the rejected status to be acknowledged", func() bool { return acknowledgedCount(p) >= 2 })
	stop()

	if got, err := os.ReadFile(file); err != nil || string(got) != statusFor("s1") {
		t.Errorf("inbox file after the rejected status = %q, %v; want the rejected envelope", got, err)
	}
	if entries, _ := os.ReadDir(filepath.Dir(file)); len(entries) != 1 {
		t.Errorf("inbox holds %d entries, want only the one status file", len(entries))
	}
}

func TestPollerKeepsAnAnswerOrCommentAlreadyInTheInbox(t *testing.T) {
	p := newPollerRig(t)
	p.session(t, "s1")
	name := commentEnvelopeID + ".comment.json"
	file := filepath.Join(p.root, "s1", "inbox", name)
	p.server.QueueInboxItem("s1", name, commentFor("s1"))
	stop := p.run(t)
	defer stop()

	waitFor(t, "the comment to be acknowledged", func() bool { return acknowledgedCount(p) >= 1 })
	p.server.QueueInboxItem("s1", name, strings.Replace(commentFor("s1"), "Seth", "Someone else", 1))
	waitFor(t, "the repeated comment to be acknowledged", func() bool { return acknowledgedCount(p) >= 2 })
	stop()

	if got, err := os.ReadFile(file); err != nil || string(got) != commentFor("s1") {
		t.Errorf("inbox file = %q, %v; want the first comment kept", got, err)
	}
}

func acknowledgedCount(p *pollerRig) int {
	count := 0
	for _, batch := range p.server.AcknowledgedAnswers() {
		count += len(batch)
	}
	return count
}
