package mailbox_test

import (
	"os"
	"path/filepath"
	"testing"
)

const refusedNoteID = "0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c05"

func noteEnvelope(kind string) string {
	return `{"kind":"` + kind + `","id":"` + refusedNoteID + `","payload":{}}`
}

func TestForwarderLeavesTheReasonDashRefusedANoteBeforeDeletingItsFile(t *testing.T) {
	r := newRig(t)
	r.server.RefuseMailboxID(refusedNoteID, "observation-limit")
	path := r.write(t, "s1", refusedNoteID+".json", noteEnvelope("mission.observation"))
	r.start(t, r.forwarder())

	waitFor(t, "the file to be deleted", func() bool { return !fileExists(path) })

	raw, err := os.ReadFile(filepath.Join(r.root, "s1", "notes", "."+refusedNoteID+".refused.json"))
	if err != nil {
		t.Fatalf("the refusal record was not written: %v", err)
	}
	want := `{"noteId":"` + refusedNoteID + `","reason":"observation-limit","issues":["payload: refused by the test"]}`
	if string(raw) != want {
		t.Errorf("refusal record = %s, want %s", raw, want)
	}
}

func TestForwarderLeavesTheReasonAsTheOneIssueWhenDashNamedNone(t *testing.T) {
	r := newRig(t)
	r.server.RefuseMailboxIDWithoutIssues(refusedNoteID, "id-in-use")
	path := r.write(t, "s1", refusedNoteID+".json", noteEnvelope("mission.observation"))
	r.start(t, r.forwarder())

	waitFor(t, "the file to be deleted", func() bool { return !fileExists(path) })

	raw, err := os.ReadFile(filepath.Join(r.root, "s1", "notes", "."+refusedNoteID+".refused.json"))
	if err != nil {
		t.Fatalf("the refusal record was not written: %v", err)
	}
	want := `{"noteId":"` + refusedNoteID + `","reason":"id-in-use","issues":["id-in-use"]}`
	if string(raw) != want {
		t.Errorf("refusal record = %s, want %s", raw, want)
	}
}

func TestForwarderLeavesNoNoteRecordForAnotherKindDashRefused(t *testing.T) {
	r := newRig(t)
	r.server.RefuseMailboxID(refusedNoteID, "malformed")
	path := r.write(t, "s1", refusedNoteID+".json", noteEnvelope("agent.heartbeat"))
	r.start(t, r.forwarder())

	waitFor(t, "the file to be deleted", func() bool { return !fileExists(path) })

	if _, err := os.Stat(filepath.Join(r.root, "s1", "notes")); err == nil {
		t.Error("a notes folder was written for an envelope that is not a note")
	}
}
