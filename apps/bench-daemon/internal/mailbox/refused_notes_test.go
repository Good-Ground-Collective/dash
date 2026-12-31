package mailbox_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runscope"
)

const refusedNoteID = "0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c05"

func noteEnvelope(kind string) string {
	return `{"kind":"` + kind + `","id":"` + refusedNoteID + `","payload":{}}`
}

func TestForwarderLeavesTheReasonDashRefusedANote(t *testing.T) {
	tests := []struct {
		name   string
		kind   string
		refuse func(r *rig)
		want   string
	}{
		{
			name: "with the issues dash named",
			kind: "mission.observation",
			refuse: func(r *rig) {
				r.server.RefuseMailboxID(refusedNoteID, "observation-limit")
			},
			want: `{"noteId":"` + refusedNoteID + `","reason":"observation-limit","issues":["payload: refused by the test"]}`,
		},
		{
			name: "as the one issue when dash named none",
			kind: "mission.observation",
			refuse: func(r *rig) {
				r.server.RefuseMailboxIDWithoutIssues(refusedNoteID, "id-in-use")
			},
			want: `{"noteId":"` + refusedNoteID + `","reason":"id-in-use","issues":["id-in-use"]}`,
		},
		{
			name: "of a report with the issues dash named",
			kind: "agent.report",
			refuse: func(r *rig) {
				r.server.RefuseMailboxID(refusedNoteID, "report-limit")
			},
			want: `{"noteId":"` + refusedNoteID + `","reason":"report-limit","issues":["payload: refused by the test"]}`,
		},
		{
			name: "of a report as the one issue when dash named none",
			kind: "agent.report",
			refuse: func(r *rig) {
				r.server.RefuseMailboxIDWithoutIssues(refusedNoteID, "id-in-use")
			},
			want: `{"noteId":"` + refusedNoteID + `","reason":"id-in-use","issues":["id-in-use"]}`,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			r := newRig(t)
			tt.refuse(r)
			path := r.write(t, "s1", refusedNoteID+".json", noteEnvelope(tt.kind))
			r.start(t, r.forwarder())

			waitFor(t, "the file to be deleted", func() bool { return !fileExists(path) })

			raw, err := os.ReadFile(filepath.Join(r.root, "s1", "notes", "."+refusedNoteID+".refused.json"))
			if err != nil {
				t.Fatalf("the refusal record was not written: %v", err)
			}
			if string(raw) != tt.want {
				t.Errorf("refusal record = %s, want %s", raw, tt.want)
			}
		})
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

func TestForwarderRefusesABoxedNoteForAnotherMissionAtOnce(t *testing.T) {
	r := newRig(t)
	forwarder := r.forwarder()
	forwarder.Gate = &runscope.Gate{Read: func() (runscope.Scope, error) {
		return runscope.Scope{Boxed: true, Sessions: []string{"s1"}}, nil
	}}
	path := r.write(t, "s1", refusedNoteID+".json",
		`{"kind":"mission.decision","id":"`+refusedNoteID+`","payload":{"sessionId":"s1","scope":{"kind":"epic","id":"owner/repo#2"}}}`)
	r.start(t, forwarder)

	waitFor(t, "the file to be deleted", func() bool { return !fileExists(path) })

	raw, err := os.ReadFile(filepath.Join(r.root, "s1", "notes", "."+refusedNoteID+".refused.json"))
	if err != nil || !strings.Contains(string(raw), "only for the mission it was assigned") {
		t.Errorf("refusal record = %s, %v, want the plain reason", raw, err)
	}
	if sent := r.server.MailboxEnvelopes(); len(sent) != 0 {
		t.Errorf("sent %q, want nothing", sent)
	}
}

func TestForwarderLogsANoteItCannotRecordARefusalForOnce(t *testing.T) {
	r := newRig(t)
	forwarder := r.forwarder()
	forwarder.Gate = &runscope.Gate{Read: func() (runscope.Scope, error) {
		return runscope.Scope{Boxed: true, Sessions: []string{"s1"}}, nil
	}}
	path := r.write(t, "s1", refusedNoteID+".json",
		`{"kind":"mission.decision","id":"`+refusedNoteID+`","payload":{"sessionId":"s1","scope":{"kind":"epic","id":"owner/repo#2"}}}`)
	blocked := filepath.Join(r.root, "s1", "notes")
	if err := os.WriteFile(blocked, []byte("in the way"), 0o600); err != nil {
		t.Fatal(err)
	}
	r.start(t, forwarder)
	for _, id := range []string{"0198f3c2-7d5e-7a41-9b0c-000000000001", "0198f3c2-7d5e-7a41-9b0c-000000000002"} {
		later := r.write(t, "s1", id+".json", `{"kind":"agent.heartbeat","id":"`+id+`","payload":{"sessionId":"s1"}}`)
		waitFor(t, "a later pass to send what follows", func() bool { return !fileExists(later) })
	}

	if got := strings.Count(r.log.text(), "keeping the note in "+path); got != 1 {
		t.Errorf("the note was logged %d times, want once:\n%s", got, r.log.text())
	}
	if err := os.Remove(blocked); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "the note to be refused", func() bool { return !fileExists(path) })
}
