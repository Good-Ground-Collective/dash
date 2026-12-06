package command_test

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
)

func TestServeUploadsArtifactContentBeforeForwardingTheEnvelopeAndWritesTheVerdictBack(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	s.daemon.MailboxRoot = filepath.Join(s.dir, "agentic")
	s.daemon.MailboxTiming = mailbox.Timing{BusyPoll: 5 * time.Millisecond, IdlePoll: 5 * time.Millisecond, PresencePoll: 5 * time.Millisecond}
	session := filepath.Join(s.daemon.MailboxRoot, "s1")
	content := "# plan"
	digest := sha256.Sum256([]byte(content))
	hash := hex.EncodeToString(digest[:])
	writeFile(t, filepath.Join(session, "artifacts", hash), content)
	artifactID := "2d8b4c5a-7e3f-4a0c-9b49-5f6e7d8c9a03"
	outbox := filepath.Join(session, "outbox", "a-1.json")
	writeFile(t, outbox, fmt.Sprintf(
		`{"schemaVersion":"1.0","kind":"agent.artifact","id":"a-1","emittedAt":"2026-12-04T10:00:00Z","payload":{"artifactId":%q,"version":1,"sessionId":"s1","kind":"markdown","title":"Plan","widths":["wide"],"variants":[{"key":"v","label":"V","content":{"sha256":%q,"mediaType":"text/markdown","bytes":6}}]}}`,
		artifactID, hash,
	))
	statusID := "4fad6e7c-9051-4c2e-9d6b-718a9fbecb25"
	s.server.QueueInboxItem("s1", artifactID+".v1.status.json", fmt.Sprintf(
		`{"schemaVersion":"1.0","kind":"artifact.status","id":%q,"emittedAt":"2026-12-04T10:00:00Z","payload":{"artifactId":%q,"artifactVersion":1,"sessionId":"s1","state":"accepted","problems":[]}}`,
		statusID, artifactID,
	))
	s.start(t)

	waitFor(t, "the envelope to be deleted", deleted(outbox))
	status := filepath.Join(session, "inbox", artifactID+".v1.status.json")
	waitFor(t, "the status file", func() bool { _, err := os.Stat(status); return err == nil })
	waitFor(t, "the acknowledgement", func() bool { return len(s.server.AcknowledgedAnswers()) > 0 })
	s.stop()

	want := []dashtest.ReceivedUpload{{SHA256: hash, MediaType: "text/markdown", Bytes: len(content)}}
	if diff := cmp.Diff(want, s.server.ArtifactUploads()); diff != "" {
		t.Errorf("uploads (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]string{"a-1"}, s.server.MailboxArtifacts()); diff != "" {
		t.Errorf("stored artifacts (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([][]string{{statusID}}, s.server.AcknowledgedAnswers()); diff != "" {
		t.Errorf("acknowledgements (-want +got):\n%s", diff)
	}
}

func TestServeGivesUploadsSixtySecondsAndLeavesTheOtherRequestsAtThirty(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	s.daemon.MailboxRoot = filepath.Join(s.dir, "agentic")
	var mu sync.Mutex
	allowed := map[string]time.Duration{}
	s.daemon.HTTPClient = &http.Client{Timeout: 30 * time.Second, Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
		if deadline, ok := r.Context().Deadline(); ok {
			mu.Lock()
			allowed[r.Method] = time.Until(deadline)
			mu.Unlock()
		}
		return http.DefaultTransport.RoundTrip(r)
	})}
	content := "# plan"
	digest := sha256.Sum256([]byte(content))
	hash := hex.EncodeToString(digest[:])
	session := filepath.Join(s.daemon.MailboxRoot, "s1")
	writeFile(t, filepath.Join(session, "artifacts", hash), content)
	outbox := filepath.Join(session, "outbox", "a-1.json")
	writeFile(t, outbox, fmt.Sprintf(
		`{"schemaVersion":"1.0","kind":"agent.artifact","id":"a-1","emittedAt":"2026-12-04T10:00:00Z","payload":{"artifactId":"2d8b4c5a-7e3f-4a0c-9b49-5f6e7d8c9a03","version":1,"sessionId":"s1","kind":"markdown","title":"Plan","widths":["wide"],"variants":[{"key":"v","label":"V","content":{"sha256":%q,"mediaType":"text/markdown","bytes":6}}]}}`,
		hash,
	))
	s.start(t)

	waitFor(t, "the envelope to be deleted", deleted(outbox))
	s.stop()

	mu.Lock()
	defer mu.Unlock()
	for _, method := range []string{http.MethodHead, http.MethodPut} {
		if got := allowed[method]; got <= 55*time.Second || got > 60*time.Second {
			t.Errorf("%s was allowed %v, want about 60s", method, got)
		}
	}
	if got := allowed[http.MethodPost]; got <= 0 || got > 30*time.Second {
		t.Errorf("POST was allowed %v, want no more than 30s", got)
	}
}

func writeFile(t *testing.T, target, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(target, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}
