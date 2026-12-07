package mailbox

import (
	"cmp"
	"encoding/json"
	"errors"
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
// session's inbox, so the wait ends instead of running to its timeout. It does
// nothing for the reason id-in-use, which Dash gives when another key holds
// the question's id and so can be given for a question that is open in Needs
// you after the relay and the daemon took over from each other, for any other envelope, a question whose id is not a UUID, or one
// whose session id an agent.answer cannot carry, and it never replaces an
// answer that is already there.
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

var errArtifactNeverArrives = errors.New("names an artifact that will never arrive")

func rejectedKey(session, artifactID string) string { return session + "\x00" + artifactID }

// noteRejected remembers that an artifact was rejected locally and deleted.
func (f *Forwarder) noteRejected(session, artifactID string) {
	if f.rejected == nil {
		f.rejected = map[string]struct{}{}
	}
	f.rejected[rejectedKey(session, artifactID)] = struct{}{}
}

// refuseMissingArtifacts takes out of the batch every agent.question naming an
// artifact that was rejected locally, since that artifact will never arrive
// and Dash would answer 409 for the question on every pass. Each is answered
// in its session's inbox as refused, with an issue at the path that names the
// artifact, and only then set aside, so a refusal that cannot be written
// leaves the file to be tried again. It answers the files still to send.
func (f *Forwarder) refuseMissingArtifacts(batch []envelopeFile, ignored map[string]struct{}) ([]envelopeFile, error) {
	if len(f.rejected) == 0 {
		return batch, nil
	}

	var kept []envelopeFile
	for _, file := range batch {
		var question struct {
			Kind    string `json:"kind"`
			Payload struct {
				Artifacts []struct {
					ArtifactID string `json:"artifactId"`
				} `json:"artifacts"`
			} `json:"payload"`
		}
		if err := json.Unmarshal(file.raw, &question); err != nil || question.Kind != "agent.question" {
			kept = append(kept, file)
			continue
		}

		var issues []dash.HeartbeatIssue
		for i, named := range question.Payload.Artifacts {
			if _, gone := f.rejected[rejectedKey(sessionOf(file.path), named.ArtifactID)]; gone {
				issues = append(issues, dash.HeartbeatIssue{
					Path:    fmt.Sprintf("payload.artifacts.%d.artifactId", i),
					Message: "The artifact will never arrive.",
				})
			}
		}
		if len(issues) == 0 {
			kept = append(kept, file)
			continue
		}

		if err := f.refuseQuestion(file, "artifact-missing", issues); err != nil {
			return nil, fmt.Errorf("tell the agent its question was refused: %w", err)
		}
		f.setAside(file.path, errArtifactNeverArrives, ignored)
	}
	return kept, nil
}
