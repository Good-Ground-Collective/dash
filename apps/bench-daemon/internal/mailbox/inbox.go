package mailbox

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"slices"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	maxAcknowledged = 100
	answerMode      = 0o600
)

// pollAnswers fetches the answers Dash holds, writes each into its session's
// inbox and acknowledges the ones now safely there. An answer's content is
// data, written as it came and never acted on.
//
// It acknowledges an answer only after its file is renamed into place, or was
// already there. It also acknowledges, after logging, an answer for a session
// whose folder is gone and an unreadable answer that names its question, so
// neither is handed over again to block the answers behind it. A file that
// cannot be written is logged and left unacknowledged; pollAnswers then returns
// an error once it has acknowledged the rest, so the Poller backs off.
func (p *Poller) pollAnswers(ctx context.Context) error {
	batch, err := p.Link.FetchAnswers(ctx)
	if err != nil {
		return err
	}

	var settled []string
	for _, unreadable := range batch.Unreadable {
		p.logRelay("ignored an answer that is not a valid agent.answer (%s)", unreadable.Problem)
		if unreadable.QuestionID != "" {
			settled = append(settled, unreadable.QuestionID)
		}
	}

	unwritten := 0
	for _, answer := range batch.Answers {
		id, err := p.settle(answer)
		if err != nil {
			unwritten++
			p.logRelay("could not write the answer to question %s, will try again: %v", answer.Payload.QuestionID, err)
			continue
		}
		if id != "" {
			settled = append(settled, id)
		}
	}

	if err := p.acknowledge(ctx, settled); err != nil {
		return err
	}
	if unwritten > 0 {
		return fmt.Errorf("could not write %d answers into their inboxes", unwritten)
	}
	return nil
}

// settle writes one answer and answers with the question to acknowledge: the
// answer's, or empty when it can only be logged.
func (p *Poller) settle(answer standards.AgentAnswerV1) (string, error) {
	questionID := answer.Payload.QuestionID

	session, err := standards.SessionDirectory(p.Root, answer.Payload.SessionID)
	if err != nil {
		p.logRelay("ignored the answer to question %s: %v", questionID, err)
		return questionID, nil
	}
	file, err := standards.AnswerFile(session, questionID)
	if err != nil {
		p.logRelay("ignored the answer to question %s: %v", questionID, err)
		return "", nil
	}

	if _, err := os.Stat(session); errors.Is(err, fs.ErrNotExist) {
		p.logRelay("dropped the answer to question %s: session %s has no mailbox folder", questionID, answer.Payload.SessionID)
		return questionID, nil
	} else if err != nil {
		return "", err
	}

	if _, err := os.Lstat(file); err == nil {
		return questionID, nil
	} else if !errors.Is(err, fs.ErrNotExist) {
		return "", err
	}

	content, err := json.Marshal(answer)
	if err != nil {
		return "", fmt.Errorf("encode the answer: %w", err)
	}
	if err := atomicfile.Write(file, content, answerMode); err != nil {
		return "", err
	}
	return questionID, nil
}

// acknowledge tells Dash these answers are written, at most 100 to a request,
// and stops awaiting each once Dash has taken the acknowledgement.
func (p *Poller) acknowledge(ctx context.Context, questionIDs []string) error {
	questionIDs = slices.Compact(slices.Sorted(slices.Values(questionIDs)))
	for chunk := range slices.Chunk(questionIDs, maxAcknowledged) {
		if err := p.Link.AckAnswers(ctx, chunk); err != nil {
			return err
		}
		for _, id := range chunk {
			p.Awaiting.Remove(id)
		}
	}
	return nil
}
