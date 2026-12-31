package mailbox

import (
	"cmp"
	"encoding/json"
	"fmt"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// recordedKinds are the envelope kinds whose refusal leaves a record: the notes
// for a mission, and an agent's report of what got in its way.
var recordedKinds = map[string]bool{
	"mission.decision":    true,
	"mission.problem":     true,
	"mission.observation": true,
	"mission.handoff":     true,
	"agent.report":        true,
}

// refusalRecord is the content of the refusal record: why Dash refused one note
// or report, as {"noteId", "reason", "issues": [string]}, the refused-note
// contract, in which noteId holds the envelope's id for a report too.
type refusalRecord struct {
	NoteID string   `json:"noteId"`
	Reason string   `json:"reason"`
	Issues []string `json:"issues"`
}

// refuseNoteOrReport leaves the reason a mission note or a report was refused
// where the one who sent it can read it, in the session's notes/ folder (see
// standards.RefusedNoteFile). Nothing else tells the sender it was refused,
// since the file is deleted once Dash has answered. Each issue is its
// path and message, or the message alone when it has no path. When Dash named
// no issues the record holds one, the reason.
//
// It writes nothing for an envelope of another kind, or whose id cannot name a
// record.
func (f *Forwarder) refuseNoteOrReport(file envelopeFile, reason string, issues []dash.HeartbeatIssue) error {
	var envelope struct {
		Kind string `json:"kind"`
		ID   string `json:"id"`
	}
	if err := json.Unmarshal(file.raw, &envelope); err != nil {
		return nil
	}
	if !recordedKinds[envelope.Kind] || !dash.IsUUID(envelope.ID) {
		return nil
	}

	target, err := standards.RefusedNoteFile(sessionOf(file.path), envelope.ID)
	if err != nil {
		return fmt.Errorf("name the refusal record: %w", err)
	}
	reason = cmp.Or(reason, "refused")
	if len(issues) == 0 {
		issues = []dash.HeartbeatIssue{{Message: reason}}
	}
	record := refusalRecord{
		NoteID: envelope.ID,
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
	if err := f.files().Write(target, content, answerMode); err != nil {
		return fmt.Errorf("write the refusal record: %w", err)
	}
	return nil
}
