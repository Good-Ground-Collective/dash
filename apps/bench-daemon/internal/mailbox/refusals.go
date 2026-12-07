package mailbox

import (
	"cmp"
	"encoding/json"
	"fmt"
	"time"
	"unicode/utf8"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/messageid"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	maxRefusalIssues  = 50
	maxRefusalPath    = 500
	maxRefusalMessage = 500
)

// refuseQuestion tells the agent waiting on an agent.question that Dash refused
// it, by writing a refused agent.answer to the question's answer file in its
// session's inbox, so the wait ends instead of running to its timeout. It does
// nothing for any other envelope or a question whose id is not a UUID, and it
// never replaces an answer that is already there.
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
	if question.Kind != "agent.question" || !dash.IsUUID(question.ID) || question.Payload.SessionID == "" {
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

func clip(text string, limit int) string {
	if utf8.RuneCountInString(text) <= limit {
		return text
	}
	return string([]rune(text)[:limit])
}
