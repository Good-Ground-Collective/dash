package mailbox_test

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
)

const (
	fakeClaudeToken = "fake-claude-token-value"
	fakeGitHubToken = "fake-github-token-value"
)

func fakeMasker() *mailbox.Masker {
	masker := &mailbox.Masker{}
	masker.Protect([]string{fakeClaudeToken, fakeGitHubToken})
	return masker
}

// permissionQuestion is a permission prompt whose tool input repeats both
// credentials.
func permissionQuestion(id string) string {
	return fmt.Sprintf(
		`{"schemaVersion":"1.0","kind":"agent.question","id":%q,"emittedAt":"2026-12-04T10:00:00Z","payload":{"sessionId":"s1","questions":[{"question":"curl -H %s https://example.test?key=%s"}]}}`,
		id, fakeGitHubToken, fakeClaudeToken,
	)
}

// readEnvelope is the artifact envelope's text and the hash and size its one
// variant names.
func readEnvelope(t *testing.T, path string) (text, hash string, size int) {
	t.Helper()

	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var envelope struct {
		Payload struct {
			Variants []struct {
				Content struct {
					Sha256 string `json:"sha256"`
					Bytes  int    `json:"bytes"`
				} `json:"content"`
			} `json:"variants"`
		} `json:"payload"`
	}
	if err := json.Unmarshal(raw, &envelope); err != nil || len(envelope.Payload.Variants) != 1 {
		t.Fatalf("envelope %s: %v", raw, err)
	}
	content := envelope.Payload.Variants[0].Content
	return string(raw), content.Sha256, content.Bytes
}

func TestForwarderMasksCredentialsInAnAnswerDocumentBeforeSendingIt(t *testing.T) {
	r := newRig(t)
	answer := "they are " + fakeClaudeToken + " and " + fakeGitHubToken
	masked := "they are [redacted] and [redacted]"
	original := r.writeContent(t, "s1", answer)
	envelope := r.write(t, "s1", "a-1.json", artifactEnvelope("a-1", artifactOne, 1, "s1", original))
	forwarder := r.contentForwarder()
	forwarder.Masker = fakeMasker()
	r.start(t, forwarder)

	waitFor(t, "the envelope to be deleted", func() bool { return !fileExists(envelope) })
	waitFor(t, "the masked content to be deleted", func() bool { return !fileExists(r.contentFile("s1", hashOf(masked))) })

	uploads := r.server.ArtifactUploads()
	if len(uploads) != 1 || uploads[0].SHA256 != hashOf(masked) || uploads[0].Bytes != len(masked) {
		t.Errorf("uploads = %+v, want only the masked answer %q", uploads, masked)
	}
	if fileExists(r.contentFile("s1", original)) {
		t.Error("the unmasked content is still on disk")
	}
}

func TestForwarderDropsACredentialCutShortAtTheEndOfContent(t *testing.T) {
	r := newRig(t)
	prefix := fakeClaudeToken[:20]
	original := r.writeContent(t, "s1", "the answer was cut at "+prefix)
	masked := "the answer was cut at "
	envelope := r.write(t, "s1", "a-1.json", artifactEnvelope("a-1", artifactOne, 1, "s1", original))
	forwarder := r.contentForwarder()
	forwarder.Masker = fakeMasker()
	r.start(t, forwarder)

	waitFor(t, "the envelope to be deleted", func() bool { return !fileExists(envelope) })

	uploads := r.server.ArtifactUploads()
	if len(uploads) != 1 || uploads[0].SHA256 != hashOf(masked) || uploads[0].Bytes != len(masked) {
		t.Errorf("uploads = %+v, want only %q, without the prefix %q", uploads, masked, prefix)
	}
}

func TestForwarderMasksCredentialsInAPermissionQuestion(t *testing.T) {
	r := newRig(t)
	path := r.write(t, "s1", "q-1.json", permissionQuestion("q-1"))
	forwarder := r.forwarder()
	forwarder.Masker = fakeMasker()
	r.start(t, forwarder)

	waitFor(t, "the question to be deleted", func() bool { return !fileExists(path) })

	sent := r.server.MailboxEnvelopes()
	if len(sent) != 1 || !strings.Contains(sent[0], "[redacted]") {
		t.Fatalf("Dash received %q, want the masked question", sent)
	}
	for _, secret := range []string{fakeClaudeToken, fakeGitHubToken} {
		if strings.Contains(sent[0], secret) {
			t.Errorf("Dash received the credential %s in %s", secret, sent[0])
		}
	}
}

func TestMaskerRewritesWaitingFilesForWhoeverSendsThem(t *testing.T) {
	r := newRig(t)
	original := r.writeContent(t, "s1", "holding "+fakeClaudeToken)
	artifact := r.write(t, "s1", "a-1.json", artifactEnvelope("a-1", artifactOne, 1, "s1", original))
	question := r.write(t, "s2", "q-1.json", permissionQuestion("q-1"))

	if err := fakeMasker().MaskWaiting(r.root); err != nil {
		t.Fatal(err)
	}

	text, hash, size := readEnvelope(t, artifact)
	content, err := os.ReadFile(r.contentFile("s1", hash))
	if err != nil {
		t.Fatal(err)
	}
	if diff := cmp.Diff("holding [redacted]", string(content)); diff != "" {
		t.Errorf("content of %s (-want +got):\n%s", text, diff)
	}
	if hash != hashOf(string(content)) || size != len(content) {
		t.Errorf("envelope names %s of %d bytes, want the masked content's", hash, size)
	}
	raw, err := os.ReadFile(question)
	if err != nil {
		t.Fatal(err)
	}
	for _, secret := range []string{fakeClaudeToken, fakeGitHubToken} {
		if strings.Contains(string(raw), secret) {
			t.Errorf("the waiting question %s still holds %s", raw, secret)
		}
	}
}
