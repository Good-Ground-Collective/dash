package command_test

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
)

func (s *servedBench) writeQuestion(t *testing.T, session, id string) string {
	t.Helper()

	outbox := filepath.Join(s.daemon.MailboxRoot, session, "outbox")
	if err := os.MkdirAll(outbox, 0o755); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(outbox, id+".json")
	envelope := fmt.Sprintf(`{"schemaVersion":"1.0","kind":"agent.question","id":%q,"emittedAt":"2026-12-04T10:00:00Z","payload":{}}`, id)
	if err := os.WriteFile(path, []byte(envelope), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

func deleted(path string) func() bool {
	return func() bool {
		_, err := os.Stat(path)
		return err != nil
	}
}

func TestServeForwardsTheMailboxUnderTheBenchKeyAndDeletesAcknowledgedFiles(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	s.daemon.MailboxRoot = filepath.Join(s.dir, "agentic")
	first := s.writeQuestion(t, "s1", "q-1")
	s.start(t)

	waitFor(t, "the first file to be deleted", deleted(first))
	second := s.writeQuestion(t, "s2", "q-2")
	waitFor(t, "the second file to be deleted", deleted(second))

	s.stop()
	if diff := cmp.Diff([]string{"q-1", "q-2"}, s.server.MailboxQuestions()); diff != "" {
		t.Errorf("stored questions (-want +got):\n%s", diff)
	}
	for _, reporter := range s.server.MailboxReporters() {
		if reporter != "bench-7" {
			t.Errorf("mailbox reported as %q, want the bench id bench-7", reporter)
		}
	}
	if _, err := os.Stat(s.state.RelayPID()); err == nil {
		t.Error("relay.pid still exists after the daemon stopped, want the claim given up")
	}
}

func TestServeForwardsTheMailboxBesideTheSampler(t *testing.T) {
	s := reportingBench(t, &steadyMeter{})
	s.daemon.MailboxRoot = filepath.Join(s.dir, "agentic")
	path := s.writeQuestion(t, "s1", "q-1")
	s.start(t)

	waitFor(t, "the file to be deleted", deleted(path))

	s.stop()
	if diff := cmp.Diff([]string{"q-1"}, s.server.MailboxQuestions()); diff != "" {
		t.Errorf("stored questions (-want +got):\n%s", diff)
	}
}

func TestServeBringsAnswersBackAndCachesPresenceBesideTheForwarder(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	s.daemon.MailboxRoot = filepath.Join(s.dir, "agentic")
	s.daemon.MailboxTiming = mailbox.Timing{BusyPoll: 5 * time.Millisecond, IdlePoll: 5 * time.Millisecond, PresencePoll: 5 * time.Millisecond}
	session := filepath.Join(s.daemon.MailboxRoot, "s1")
	if err := os.MkdirAll(session, 0o755); err != nil {
		t.Fatal(err)
	}
	questionID := "0b6f2a3e-5c1d-4e8a-9f27-3d4c5b6a7e81"
	s.server.QueueAnswer(fmt.Sprintf(
		`{"schemaVersion":"1.0","kind":"agent.answer","id":"9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d","emittedAt":"2026-12-04T10:00:00Z","payload":{"questionId":%q,"sessionId":"s1","outcome":"answered","answeredIn":"dash","answers":[{"question":"Ship it?","selected":["Yes"]}]}}`,
		questionID,
	))
	s.server.SetPresence(true, nil)
	s.start(t)

	answer := filepath.Join(session, "inbox", questionID+".answer.json")
	waitFor(t, "the answer file", func() bool { _, err := os.Stat(answer); return err == nil })
	waitFor(t, "the acknowledgement", func() bool { return len(s.server.AcknowledgedAnswers()) > 0 })
	waitFor(t, "away.json", func() bool { _, err := os.Stat(s.state.AwayCache()); return err == nil })
	s.stop()

	raw, err := os.ReadFile(s.state.AwayCache())
	if err != nil || !strings.Contains(string(raw), `"away":true`) {
		t.Errorf("away.json = %q, %v; want the owner away", raw, err)
	}
	if diff := cmp.Diff([][]string{{questionID}}, s.server.AcknowledgedAnswers()); diff != "" {
		t.Errorf("acknowledgements (-want +got):\n%s", diff)
	}
}

func TestServeCachesPresenceBesideTheSampler(t *testing.T) {
	s := reportingBench(t, &steadyMeter{})
	s.daemon.MailboxRoot = filepath.Join(s.dir, "agentic")
	s.daemon.MailboxTiming = mailbox.Timing{PresencePoll: 5 * time.Millisecond}
	s.server.SetPresence(false, nil)
	s.start(t)

	waitFor(t, "away.json", func() bool { _, err := os.Stat(s.state.AwayCache()); return err == nil })
	s.stop()
}
