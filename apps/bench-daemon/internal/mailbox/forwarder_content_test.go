package mailbox_test

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	artifactOne = "2d8b4c5a-7e3f-4a0c-9b49-5f6e7d8c9a03"
	artifactTwo = "3e9c5d6b-8f40-4b1d-8c5a-607f8e9dab14"
)

func (r *rig) contentForwarder() *mailbox.Forwarder {
	forwarder := r.forwarder()
	forwarder.HasContent = func(ctx context.Context, sha string) (bool, error) {
		return r.client.HasArtifact(ctx, "seth-laptop", *r.key.Load(), sha)
	}
	forwarder.UploadContent = func(ctx context.Context, sha, mediaType string, content []byte) error {
		return r.client.UploadArtifact(ctx, "seth-laptop", *r.key.Load(), sha, mediaType, content)
	}
	return forwarder
}

func hashOf(content string) string {
	digest := sha256.Sum256([]byte(content))
	return hex.EncodeToString(digest[:])
}

func artifactEnvelope(id, artifactID string, version int, session string, hashes ...string) string {
	variants := make([]string, len(hashes))
	for i, hash := range hashes {
		variants[i] = fmt.Sprintf(`{"key":"v%d","label":"V%d","content":{"sha256":%q,"mediaType":"text/markdown","bytes":4}}`, i, i, hash)
	}
	return fmt.Sprintf(
		`{"schemaVersion":"1.0","kind":"agent.artifact","id":%q,"emittedAt":"2026-12-04T10:00:00Z","payload":{"artifactId":%q,"version":%d,"sessionId":%q,"kind":"markdown","title":"Plan","widths":["wide"],"variants":[%s]}}`,
		id, artifactID, version, session, strings.Join(variants, ","),
	)
}

func (r *rig) writeContent(t *testing.T, session, content string) string {
	t.Helper()

	hash := hashOf(content)
	folder := filepath.Join(r.root, session, "artifacts")
	if err := os.MkdirAll(folder, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(folder, hash), []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	return hash
}

func (r *rig) contentFile(session, hash string) string {
	return filepath.Join(r.root, session, "artifacts", hash)
}

func (r *rig) status(t *testing.T, session, artifactID string, version int) standards.ArtifactStatusV1 {
	t.Helper()

	raw, err := os.ReadFile(filepath.Join(r.root, session, "inbox", fmt.Sprintf("%s.v%d.status.json", artifactID, version)))
	if err != nil {
		t.Fatalf("the rejection was not written to the inbox: %v", err)
	}
	var status standards.ArtifactStatusV1
	if err := json.Unmarshal(raw, &status); err != nil {
		t.Fatalf("the rejection is not a valid artifact.status: %v\n%s", err, raw)
	}
	return status
}

func TestForwarderUploadsMissingContentBeforePostingTheEnvelopeThenDeletesBoth(t *testing.T) {
	r := newRig(t)
	hash := r.writeContent(t, "s1", "# hi")
	envelope := r.write(t, "s1", "a-1.json", artifactEnvelope("a-1", artifactOne, 1, "s1", hash))
	r.start(t, r.contentForwarder())

	content := r.contentFile("s1", hash)
	waitFor(t, "the envelope to be deleted", func() bool { return !fileExists(envelope) })
	waitFor(t, "the content file to be deleted", func() bool { return !fileExists(content) })

	want := []dashtest.ReceivedUpload{{SHA256: hash, MediaType: "text/markdown", Bytes: 4}}
	if diff := cmp.Diff(want, r.server.ArtifactUploads()); diff != "" {
		t.Errorf("uploads (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]string{"a-1"}, r.server.MailboxArtifacts()); diff != "" {
		t.Errorf("stored artifacts (-want +got):\n%s", diff)
	}
	if got := r.server.MailboxConflicts(); got != 0 {
		t.Errorf("Dash answered %d batches 409, want the content uploaded before the envelope", got)
	}
}

func TestForwarderSkipsContentDashAlreadyHolds(t *testing.T) {
	r := newRig(t)
	hash := hashOf("# hi")
	r.server.HoldArtifact(hash)
	envelope := r.write(t, "s1", "a-1.json", artifactEnvelope("a-1", artifactOne, 1, "s1", hash))
	r.start(t, r.contentForwarder())

	waitFor(t, "the envelope to be deleted", func() bool { return !fileExists(envelope) })

	if got := r.server.ArtifactUploads(); len(got) != 0 {
		t.Errorf("uploads = %v, want none for content Dash holds", got)
	}
	if diff := cmp.Diff([]string{hash}, r.server.ArtifactHeads()); diff != "" {
		t.Errorf("heads (-want +got):\n%s", diff)
	}
}

func TestForwarderDoesNotAskAgainForContentItConfirmed(t *testing.T) {
	r := newRig(t)
	stop := r.start(t, r.contentForwarder())
	hash := r.writeContent(t, "s1", "# hi")
	first := r.write(t, "s1", "a-1.json", artifactEnvelope("a-1", artifactOne, 1, "s1", hash))
	waitFor(t, "the first envelope to be deleted", func() bool { return !fileExists(first) })

	second := r.write(t, "s1", "a-2.json", artifactEnvelope("a-2", artifactOne, 2, "s1", hash))
	waitFor(t, "the second envelope to be deleted", func() bool { return !fileExists(second) })
	stop()

	if diff := cmp.Diff([]string{hash}, r.server.ArtifactHeads()); diff != "" {
		t.Errorf("heads (-want +got):\n%s", diff)
	}
	if got := len(r.server.ArtifactUploads()); got != 1 {
		t.Errorf("%d uploads, want the content sent once", got)
	}
	if diff := cmp.Diff([]string{"a-1", "a-2"}, r.server.MailboxArtifacts()); diff != "" {
		t.Errorf("stored artifacts (-want +got):\n%s", diff)
	}
}

func TestForwarderChecksEveryVariantsContentOnce(t *testing.T) {
	r := newRig(t)
	first, second := r.writeContent(t, "s1", "# one"), r.writeContent(t, "s1", "# two")
	envelope := r.write(t, "s1", "a-1.json", artifactEnvelope("a-1", artifactOne, 1, "s1", first, second, first))
	r.start(t, r.contentForwarder())

	waitFor(t, "the envelope to be deleted", func() bool { return !fileExists(envelope) })

	if diff := cmp.Diff([]string{first, second}, r.server.ArtifactHeads()); diff != "" {
		t.Errorf("heads (-want +got):\n%s", diff)
	}
	if got := len(r.server.ArtifactUploads()); got != 2 {
		t.Errorf("%d uploads, want one per distinct content", got)
	}
}

func TestForwarderAnswersContentDashRefusesInTheInboxAndDeletesTheEnvelope(t *testing.T) {
	cases := []struct {
		issue string
		code  standards.ArtifactStatusV1PayloadProblemsElemCode
	}{
		{"hash-mismatch", standards.ArtifactStatusV1PayloadProblemsElemCodeHashMismatch},
		{"too-large", standards.ArtifactStatusV1PayloadProblemsElemCodeTooLarge},
		{"unsupported-media-type", standards.ArtifactStatusV1PayloadProblemsElemCodeUnsupportedKind},
	}
	for _, tc := range cases {
		t.Run(tc.issue, func(t *testing.T) {
			r := newRig(t)
			r.server.RefuseArtifactUploads(http.StatusUnprocessableEntity, tc.issue)
			hash := r.writeContent(t, "s1", "# hi")
			envelope := r.write(t, "s1", "a-1.json", artifactEnvelope("a-1", artifactOne, 3, "s1", hash))
			r.start(t, r.contentForwarder())

			content := r.contentFile("s1", hash)
			waitFor(t, "the envelope to be deleted", func() bool { return !fileExists(envelope) })
			waitFor(t, "the content file to be deleted", func() bool { return !fileExists(content) })

			status := r.status(t, "s1", artifactOne, 3)
			if status.Payload.State != standards.ArtifactStatusV1PayloadStateRejected || status.Payload.SessionID != "s1" {
				t.Errorf("status = %+v, want a rejection for session s1", status.Payload)
			}
			if len(status.Payload.Problems) != 1 || status.Payload.Problems[0].Code != tc.code {
				t.Errorf("problems = %+v, want one with code %s", status.Payload.Problems, tc.code)
			}
			if got := r.server.MailboxArtifacts(); len(got) != 0 {
				t.Errorf("Dash stored %v, want the refused artifact never posted", got)
			}
		})
	}
}

func TestForwarderRejectsAnArtifactWhoseContentFileIsMissing(t *testing.T) {
	r := newRig(t)
	hash := hashOf("# never written")
	envelope := r.write(t, "s1", "a-1.json", artifactEnvelope("a-1", artifactOne, 1, "s1", hash))
	r.start(t, r.contentForwarder())

	waitFor(t, "the envelope to be deleted", func() bool { return !fileExists(envelope) })

	status := r.status(t, "s1", artifactOne, 1)
	if len(status.Payload.Problems) != 1 || status.Payload.Problems[0].Code != standards.ArtifactStatusV1PayloadProblemsElemCodeHashMismatch {
		t.Errorf("problems = %+v, want one hash-mismatch", status.Payload.Problems)
	}
	if got := len(r.server.ArtifactUploads()) + len(r.server.MailboxArtifacts()); got != 0 {
		t.Errorf("Dash received %d uploads and artifacts, want none", got)
	}
}

func TestForwarderRejectsOnlyTheArtifactWithBadContentAndSendsTheRest(t *testing.T) {
	r := newRig(t)
	good := r.writeContent(t, "s1", "# good")
	bad := hashOf("# missing")
	goodFile := r.write(t, "s1", "a-1.json", artifactEnvelope("a-1", artifactOne, 1, "s1", good))
	badFile := r.write(t, "s1", "a-2.json", artifactEnvelope("a-2", artifactTwo, 1, "s1", bad))
	r.start(t, r.contentForwarder())

	waitFor(t, "both envelopes to be dealt with", func() bool { return !fileExists(goodFile) && !fileExists(badFile) })

	if diff := cmp.Diff([]string{"a-1"}, r.server.MailboxArtifacts()); diff != "" {
		t.Errorf("stored artifacts (-want +got):\n%s", diff)
	}
	r.status(t, "s1", artifactTwo, 1)
}

func TestForwarderKeepsEveryFileWhileUploadsFailAndSendsOnceTheyWork(t *testing.T) {
	cases := []struct {
		name string
		fail func(*dashtest.Server)
		mend func(*dashtest.Server)
	}{
		{
			"artifact routes down",
			func(s *dashtest.Server) { s.SetArtifactOutage(true) },
			func(s *dashtest.Server) { s.SetArtifactOutage(false) },
		},
		{
			"upload fails with 500",
			func(s *dashtest.Server) { s.RefuseArtifactUploads(http.StatusInternalServerError, "") },
			func(s *dashtest.Server) { s.RefuseArtifactUploads(0, "") },
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := newRig(t)
			tc.fail(r.server)
			hash := r.writeContent(t, "s1", "# hi")
			envelope := r.write(t, "s1", "a-1.json", artifactEnvelope("a-1", artifactOne, 1, "s1", hash))
			question := r.writeQuestion(t, "s1", "q-1")
			out := &syncedBuffer{}
			forwarder := r.contentForwarder()
			forwarder.Out = out
			r.start(t, forwarder)

			waitFor(t, "the failed attempt to be reported", func() bool { return strings.Contains(out.String(), "could not send the mailbox") })
			for _, file := range []string{envelope, question, r.contentFile("s1", hash)} {
				if !fileExists(file) {
					t.Errorf("%s was deleted while Dash could not take the content", file)
				}
			}
			if got := r.server.MailboxDeliveries(); got != 0 {
				t.Errorf("Dash received %d envelopes, want none posted until the upload works", got)
			}

			tc.mend(r.server)
			waitFor(t, "the files to be sent", func() bool { return !fileExists(envelope) && !fileExists(question) })
			if diff := cmp.Diff([]string{"a-1"}, r.server.MailboxArtifacts()); diff != "" {
				t.Errorf("stored artifacts (-want +got):\n%s", diff)
			}
			if _, err := os.Stat(filepath.Join(r.root, "s1", "inbox")); err == nil {
				t.Error("an inbox was written, want no rejection for a failure that can be retried")
			}
		})
	}
}

func TestForwarderKeepsFilesAndLeavesNoRejectionWhenDashRefusesTheKey(t *testing.T) {
	r := newRig(t)
	r.useKey("dash_bench_REVOKED")
	hash := r.writeContent(t, "s1", "# hi")
	envelope := r.write(t, "s1", "a-1.json", artifactEnvelope("a-1", artifactOne, 1, "s1", hash))
	r.start(t, r.contentForwarder())

	waitFor(t, "the key to be refused", func() bool { return r.server.ArtifactKeyRefusals() >= 1 })

	if !fileExists(envelope) || !fileExists(r.contentFile("s1", hash)) {
		t.Error("files were deleted after Dash refused the key")
	}
	if fileExists(filepath.Join(r.root, "s1", "inbox")) {
		t.Error("an inbox was written, want no rejection for a refused key")
	}

	r.useKey(apiKey)
	waitFor(t, "the envelope to be sent under the working key", func() bool { return !fileExists(envelope) })
}

func TestForwarderKeepsFilesAndUploadsAgainWhenTheMailboxAnswers409(t *testing.T) {
	r := newRig(t)
	stop := r.start(t, r.contentForwarder())
	hash := r.writeContent(t, "s1", "# hi")
	first := r.write(t, "s1", "a-1.json", artifactEnvelope("a-1", artifactOne, 1, "s1", hash))
	waitFor(t, "the first envelope to be deleted", func() bool { return !fileExists(first) })
	content := r.contentFile("s1", hash)
	waitFor(t, "the first content file to be deleted", func() bool { return !fileExists(content) })

	r.server.ForgetArtifacts()
	r.writeContent(t, "s1", "# hi")
	second := r.write(t, "s1", "a-2.json", artifactEnvelope("a-2", artifactOne, 2, "s1", hash))
	waitFor(t, "the second envelope to be deleted", func() bool { return !fileExists(second) })
	stop()

	if got := r.server.MailboxConflicts(); got < 1 {
		t.Errorf("Dash answered %d batches 409, want the stale confirmation to be caught", got)
	}
	if got := len(r.server.ArtifactUploads()); got != 2 {
		t.Errorf("%d uploads, want the content sent again after the 409", got)
	}
	if diff := cmp.Diff([]string{"a-1", "a-2"}, r.server.MailboxArtifacts()); diff != "" {
		t.Errorf("stored artifacts (-want +got):\n%s", diff)
	}
}

func TestForwarderKeepsContentWhileAnotherEnvelopeInTheSessionStillNamesIt(t *testing.T) {
	r := newRig(t)
	hash := r.writeContent(t, "s1", "# shared")
	files := make([]string, 101)
	for i := range files {
		name := fmt.Sprintf("a-%03d", i)
		files[i] = r.write(t, "s1", name+".json", artifactEnvelope(name, artifactOne, i+1, "s1", hash))
	}

	var calls atomic.Int32
	forwarder := r.contentForwarder()
	send := forwarder.Send
	forwarder.Send = func(ctx context.Context, batch []json.RawMessage) ([]dash.MailboxResult, error) {
		if calls.Add(1) > 1 {
			return nil, errors.New("Dash is unreachable")
		}
		return send(ctx, batch)
	}
	r.start(t, forwarder)

	waitFor(t, "the first batch to be deleted", func() bool { return !fileExists(files[0]) })
	waitFor(t, "the second batch to be tried", func() bool { return calls.Load() >= 2 })

	if !fileExists(files[100]) {
		t.Fatal("the last envelope was deleted, want it kept while Dash is unreachable")
	}
	if !fileExists(r.contentFile("s1", hash)) {
		t.Error("the content was deleted while an envelope in the session still names it")
	}
	if got := len(slices.DeleteFunc(slices.Clone(files), func(file string) bool { return !fileExists(file) })); got != 1 {
		t.Errorf("%d envelope files remain, want only the last", got)
	}
}

func TestForwarderSendsTheRestOneByOneWhenOneEnvelopesContentNeverArrives(t *testing.T) {
	r := newRig(t)
	good := r.writeContent(t, "s1", "# good")
	bad := r.writeContent(t, "s1", "# bad")
	r.server.WithholdArtifact(bad)
	first := r.write(t, "s1", "a-1.json", artifactEnvelope("a-1", artifactOne, 1, "s1", good))
	stuck := r.write(t, "s1", "a-2.json", artifactEnvelope("a-2", artifactTwo, 1, "s1", bad))
	last := r.writeQuestion(t, "s1", "q-3")
	r.start(t, r.contentForwarder())

	waitFor(t, "the envelopes around the stuck one to be deleted", func() bool { return !fileExists(first) && !fileExists(last) })
	waitFor(t, "the stuck envelope to be tried again", func() bool { return r.server.MailboxConflicts() >= 3 })

	if !fileExists(stuck) {
		t.Error("the envelope whose content never arrived was deleted, want it kept")
	}
	if diff := cmp.Diff([]string{"a-1"}, r.server.MailboxArtifacts()); diff != "" {
		t.Errorf("stored artifacts (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]string{"q-3"}, r.server.MailboxQuestions()); diff != "" {
		t.Errorf("stored questions (-want +got):\n%s", diff)
	}
	if fileExists(r.contentFile("s1", good)) {
		t.Error("the delivered envelope's content is still there")
	}
	if !fileExists(r.contentFile("s1", bad)) {
		t.Error("the stuck envelope's content was deleted, want it kept for the retry")
	}
}

func TestForwarderLeavesAnInvalidContentHashToDashAndSendsTheBatch(t *testing.T) {
	r := newRig(t)
	good := r.writeContent(t, "s1", "# good")
	cases := []string{"", "not-a-hash", strings.ToUpper(good)}
	var files []string
	for i, sha := range cases {
		name := fmt.Sprintf("a-%d", i)
		files = append(files, r.write(t, "s1", name+".json", artifactEnvelope(name, artifactOne, i+1, "s1", sha)))
	}
	valid := r.write(t, "s1", "b-1.json", artifactEnvelope("b-1", artifactTwo, 1, "s1", good))
	r.start(t, r.contentForwarder())

	waitFor(t, "every envelope to be deleted", func() bool {
		for _, file := range append(files, valid) {
			if fileExists(file) {
				return false
			}
		}
		return true
	})

	if diff := cmp.Diff([]string{good}, r.server.ArtifactHeads()); diff != "" {
		t.Errorf("heads (-want +got):\n%s", diff)
	}
	if got := r.server.ArtifactUploads(); len(got) != 1 || got[0].SHA256 != good {
		t.Errorf("uploads = %+v, want only the valid content", got)
	}
	if diff := cmp.Diff([]string{"b-1"}, r.server.MailboxArtifacts()); diff != "" {
		t.Errorf("stored artifacts (-want +got):\n%s", diff)
	}
	if got := r.server.MailboxConflicts(); got != 0 {
		t.Errorf("%d batches answered 409, want an invalid hash left to Dash's validation", got)
	}
	if got := r.server.MailboxDeliveries(); got != 4 {
		t.Errorf("Dash received %d envelopes, want all 4 posted in the batch", got)
	}
}
