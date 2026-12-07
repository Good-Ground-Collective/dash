package mailbox

import (
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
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

var errArtifactNeverArrives = errors.New("names an artifact that will never arrive")

func rejectedKey(session, artifactID string) string { return session + "\x00" + artifactID }

// forgetRejected forgets a rejected artifact once the agent has published it
// again and Dash has taken the new version.
func (f *Forwarder) forgetRejected(session, artifactID string) {
	delete(f.rejected, rejectedKey(session, artifactID))
}

// artifactWaiting is true when an agent.artifact for the artifact is waiting in
// the session's outbox, since it may be a corrected version that will arrive.
func (f *Forwarder) artifactWaiting(session, artifactID string) bool {
	entries, err := os.ReadDir(filepath.Join(session, "outbox"))
	if err != nil {
		return false
	}
	for _, entry := range entries {
		name := entry.Name()
		if strings.HasPrefix(name, ".") || !strings.HasSuffix(name, ".json") {
			continue
		}
		raw, err := os.ReadFile(filepath.Join(session, "outbox", name))
		if err != nil {
			continue
		}
		if artifact, ok := readArtifact(raw); ok && artifact.artifactID == artifactID {
			return true
		}
	}
	return false
}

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
// leaves the file in the outbox to be tried again on the next pass, without
// holding up the rest. It answers the files still to send.
func (f *Forwarder) refuseMissingArtifacts(batch []envelopeFile, ignored map[string]struct{}) []envelopeFile {
	if len(f.rejected) == 0 {
		return batch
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
			_, gone := f.rejected[rejectedKey(sessionOf(file.path), named.ArtifactID)]
			if gone && !f.artifactWaiting(sessionOf(file.path), named.ArtifactID) {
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

		if f.tryRefuseQuestion(file, "artifact-missing", issues) {
			f.setAside(file.path, errArtifactNeverArrives, ignored)
		}
	}
	return kept
}

// tryRefuseQuestion writes the refusal and answers whether it is written. One
// that cannot be written is logged and leaves only that file in the outbox, to
// be tried again on the next pass, so one session's unwritable inbox never
// holds up the others.
func (f *Forwarder) tryRefuseQuestion(file envelopeFile, reason string, issues []dash.HeartbeatIssue) bool {
	if err := f.refuseQuestion(file, reason, issues); err != nil {
		f.logRelay("could not tell the agent its question was refused, so %s stays in the outbox: %v", file.path, err)
		return false
	}
	return true
}
