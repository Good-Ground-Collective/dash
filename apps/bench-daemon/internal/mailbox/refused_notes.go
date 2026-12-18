package mailbox

import (
	"cmp"
	"encoding/json"
	"fmt"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// noteKinds are the envelope kinds that are notes for a mission.
var noteKinds = map[string]bool{
	"mission.decision":    true,
	"mission.problem":     true,
	"mission.observation": true,
	"mission.handoff":     true,
}

// refusedNoteRecord is the content of the refusal record: why Dash refused one
// note, as {"noteId", "reason", "issues": [string]}, the refused-note contract.
type refusedNoteRecord struct {
	NoteID string   `json:"noteId"`
	Reason string   `json:"reason"`
	Issues []string `json:"issues"`
}

// refuseNote leaves the reason Dash refused a mission note where the one who
// sent it can read it, in the session's notes/ folder (see
// standards.RefusedNoteFile). Nothing else tells the sender the note was
// refused, since the file is deleted once Dash has answered. Each issue is its
// path and message, or the message alone when it has no path. When Dash named
// no issues the record holds one, the reason.
//
// It writes nothing for an envelope that is not a note, or whose id cannot name
// a record.
func (f *Forwarder) refuseNote(file envelopeFile, reason string, issues []dash.HeartbeatIssue) error {
	var note struct {
		Kind string `json:"kind"`
		ID   string `json:"id"`
	}
	if err := json.Unmarshal(file.raw, &note); err != nil {
		return nil
	}
	if !noteKinds[note.Kind] || !dash.IsUUID(note.ID) {
		return nil
	}

	target, err := standards.RefusedNoteFile(sessionOf(file.path), note.ID)
	if err != nil {
		return fmt.Errorf("name the refusal record: %w", err)
	}
	reason = cmp.Or(reason, "refused")
	if len(issues) == 0 {
		issues = []dash.HeartbeatIssue{{Message: reason}}
	}
	record := refusedNoteRecord{
		NoteID: note.ID,
		Reason: clip(reason, maxRefusalMessage),
		Issues: make([]string, 0, min(len(issues), maxRefusalIssues)),
	}
	for _, issue := range issues[:min(len(issues), maxRefusalIssues)] {
		text := issue.Message
		if issue.Path != "" {
			text = issue.Path + ": " + issue.Message
		}
		record.Issues = append(record.Issues, clip(text, maxRefusalMessage))
	}

	content, err := json.Marshal(record)
	if err != nil {
		return fmt.Errorf("encode the refusal record: %w", err)
	}
	if err := atomicfile.Write(target, content, answerMode); err != nil {
		return fmt.Errorf("write the refusal record: %w", err)
	}
	return nil
}
