package mailbox_test

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
)

func (r *rig) writeArtifactToOutbox(t *testing.T, session string, version int) string {
	t.Helper()

	hash := r.writeContent(t, session, "# hi")
	name := fmt.Sprintf("artifact-%d.json", version)
	return r.write(t, session, name, artifactEnvelope(fmt.Sprintf("a-%d", version), artifactOne, version, session, hash))
}

func TestForwarderAwaitsTheVerdictOfAnArtifactDashTook(t *testing.T) {
	r := newRig(t)
	awaiting := &mailbox.OpenQuestions{Path: filepath.Join(t.TempDir(), "relay-open-questions.json")}
	forwarder := r.contentForwarder()
	forwarder.Questions = awaiting
	path := r.writeArtifactToOutbox(t, "s1", 2)
	r.start(t, forwarder)

	waitFor(t, "the file to be deleted", func() bool { return !fileExists(path) })

	if !awaiting.Any() {
		t.Error("Any() = false, want the artifact Dash took to await its verdict")
	}
	saved := readStateFile(t, awaiting.Path)
	if _, present := saved["awaitingVerdicts"].(map[string]any)[firstArtifactKey]; !present {
		t.Errorf("state file = %v, want awaitingVerdicts to name %s", saved, firstArtifactKey)
	}
}

func TestForwarderLeavesTheReasonDashRefusedAnArtifactAndDoesNotAwaitIt(t *testing.T) {
	r := newRig(t)
	awaiting := &mailbox.OpenQuestions{Path: filepath.Join(t.TempDir(), "relay-open-questions.json")}
	forwarder := r.contentForwarder()
	forwarder.Questions = awaiting
	r.server.RefuseMailboxID("a-2", "malformed")
	path := r.writeArtifactToOutbox(t, "s1", 2)
	r.start(t, forwarder)

	waitFor(t, "the file to be deleted", func() bool { return !fileExists(path) })

	if awaiting.Any() {
		t.Error("Any() = true, want an artifact Dash refused as invalid not to be awaited")
	}
	raw, err := os.ReadFile(filepath.Join(r.root, "s1", "artifacts", "."+artifactOne+".v2.refused.json"))
	if err != nil {
		t.Fatalf("the refusal record was not written: %v", err)
	}
	want := `{"artifactId":"` + artifactOne + `","version":2,"reason":"malformed","issues":[{"path":"payload","message":"refused by the test"}]}`
	if string(raw) != want {
		t.Errorf("refusal record = %s, want %s", raw, want)
	}
	if _, err := os.Stat(filepath.Join(r.root, "s1", "inbox", artifactOne+".v2.status.json")); err == nil {
		t.Error("an artifact.status was written for a refused artifact, want only the refusal record")
	}
}

func TestForwarderAwaitsAnArtifactPublishedAgainAfterDashRefusedItAndDeletesTheRefusal(t *testing.T) {
	r := newRig(t)
	awaiting := &mailbox.OpenQuestions{Path: filepath.Join(t.TempDir(), "relay-open-questions.json")}
	forwarder := r.contentForwarder()
	forwarder.Questions = awaiting
	r.server.RefuseMailboxID("a-2", "malformed")
	refused := r.writeArtifactToOutbox(t, "s1", 2)
	stop := r.start(t, forwarder)
	waitFor(t, "the refused file to be deleted", func() bool { return !fileExists(refused) })
	record := filepath.Join(r.root, "s1", "artifacts", "."+artifactOne+".v2.refused.json")
	if !fileExists(record) {
		t.Fatal("the refusal record was not written")
	}

	hash := r.writeContent(t, "s1", "# corrected")
	republished := r.write(t, "s1", "artifact-2-corrected.json", artifactEnvelope("a-2-corrected", artifactOne, 2, "s1", hash))
	waitFor(t, "the corrected file to be deleted", func() bool { return !fileExists(republished) })
	stop()

	if fileExists(record) {
		t.Error("the refusal record is still there for a version Dash took")
	}
	if !awaiting.Any() {
		t.Error("Any() = false, want the corrected artifact awaited after Dash took it")
	}
}

func TestForwarderKeepsTheRefusalOfAnotherVersionWhenAVersionIsTaken(t *testing.T) {
	r := newRig(t)
	forwarder := r.contentForwarder()
	r.server.RefuseMailboxID("a-2", "malformed")
	refused := r.writeArtifactToOutbox(t, "s1", 2)
	r.start(t, forwarder)
	waitFor(t, "the refused file to be deleted", func() bool { return !fileExists(refused) })
	taken := r.writeArtifactToOutbox(t, "s1", 3)
	waitFor(t, "the next version to be deleted", func() bool { return !fileExists(taken) })

	if !fileExists(filepath.Join(r.root, "s1", "artifacts", fmt.Sprintf(".%s.v2.refused.json", artifactOne))) {
		t.Error("the refusal of version 2 was deleted when version 3 was taken")
	}
}
