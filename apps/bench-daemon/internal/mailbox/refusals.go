package mailbox

import (
	"cmp"
	"encoding/json"
	"fmt"
	"time"
	"unicode/utf16"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/messageid"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	maxSessionID      = 256
	maxRefusalIssues  = 50
	maxRefusalPath    = 500
	maxRefusalMessage = 500
)

// refuseQuestion tells the agent waiting on an agent.question that Dash refused
// it, by writing a refused agent.answer to the question's answer file in its
// session's inbox, so the wait ends instead of running to its timeout.
//
// It writes nothing for the reason id-in-use. Dash gives that reason when
// another key holds the question's id, which also happens for a question that
// is open in Needs you after the relay and the daemon took over from each
// other, and that agent must keep waiting.
//
// It also writes nothing for an envelope that is not an agent.question, a
// question whose id is not a UUID, or one whose session id an agent.answer
// cannot carry, and it never replaces an answer that is already there.
func (f *Forwarder) refuseQuestion(file envelopeFile, reason string, issues []dash.HeartbeatIssue) error {
	var question struct {
		Kind    string `json:"kind"`
		ID      string `json:"id"`
		Payload struct {
			SessionID string `json:"sessionId"`
		} `json:"payload"`
	}
	if err := json.Unmarshal(file.raw, &question); err != nil {
		return nil
	}
	if reason == "id-in-use" || question.Kind != "agent.question" || !dash.IsUUID(question.ID) || !validSessionID(question.Payload.SessionID) {
		return nil
	}

	target, err := standards.AnswerFile(sessionOf(file.path), question.ID)
	if err != nil {
		return fmt.Errorf("name the refusal file: %w", err)
	}
	present, err := exists(target)
	if err != nil {
		return fmt.Errorf("check the refusal file: %w", err)
	}
	if present {
		return nil
	}

	content, err := json.Marshal(refusalAnswer(question.ID, question.Payload.SessionID, reason, issues))
	if err != nil {
		return fmt.Errorf("encode the refusal: %w", err)
	}
	if err := atomicfile.Write(target, content, answerMode); err != nil {
		return fmt.Errorf("write the refusal: %w", err)
	}
	return nil
}

func refusalAnswer(questionID, sessionID, reason string, issues []dash.HeartbeatIssue) standards.AgentAnswerV1 {
	if len(issues) == 0 {
		issues = []dash.HeartbeatIssue{{Message: cmp.Or(reason, "refused")}}
	}

	named := make([]standards.AgentAnswerV1PayloadIssuesElem, 0, min(len(issues), maxRefusalIssues))
	for _, issue := range issues[:min(len(issues), maxRefusalIssues)] {
		named = append(named, standards.AgentAnswerV1PayloadIssuesElem{
			Path:    clip(issue.Path, maxRefusalPath),
			Message: clip(issue.Message, maxRefusalMessage),
		})
	}

	return standards.AgentAnswerV1{
		EmittedAt:     time.Now().UTC(),
		ID:            messageid.New(),
		Kind:          "agent.answer",
		SchemaVersion: "1.1",
		Payload: standards.AgentAnswerV1Payload{
			QuestionID: questionID,
			SessionID:  sessionID,
			Outcome:    standards.AgentAnswerV1PayloadOutcomeRefused,
			AnsweredIn: standards.AgentAnswerV1PayloadAnsweredInDash,
			Answers:    []standards.AgentAnswerV1PayloadAnswersElem{},
			Issues:     named,
		},
	}
}

// clip keeps text within limit characters, counted in UTF-16 code units as the
// standards schemas count them, without splitting a character.
func clip(text string, limit int) string {
	units := 0
	for i, r := range text {
		units += utf16.RuneLen(r)
		if units > limit {
			return text[:i]
		}
	}
	return text
}

// validSessionID reports whether an agent.answer can carry sessionID: 1 to 256
// characters, counted as clip counts them.
func validSessionID(sessionID string) bool {
	return sessionID != "" && clip(sessionID, maxSessionID) == sessionID
}

// refuseOrLog writes the refusal of a question, an artifact or a note. One that cannot
// be written is logged and the caller goes on to set the file aside or delete
// it all the same: a session folder that cannot be written cannot carry an
// answer either, and a lasting fault must not keep a file, and the sender,
// busy for ever.
func (f *Forwarder) refuseOrLog(file envelopeFile, reason string, issues []dash.HeartbeatIssue) {
	if err := f.refuseQuestion(file, reason, issues); err != nil {
		f.logRelay("could not tell the agent its question in %s was refused: %v", file.path, err)
	}
	if err := f.refuseArtifact(file, reason, issues); err != nil {
		f.logRelay("could not record why the artifact in %s was refused: %v", file.path, err)
	}
	if err := f.refuseNote(file, reason, issues); err != nil {
		f.logRelay("could not record why the note in %s was refused: %v", file.path, err)
	}
}
