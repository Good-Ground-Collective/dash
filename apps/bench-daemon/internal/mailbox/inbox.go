package mailbox

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"slices"
	"syscall"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	maxAcknowledged = 100
	answerMode      = 0o600
)

// pollAnswers acknowledges what is still owed, fetches the answers Dash holds,
// writes each into its session's inbox and acknowledges the ones now safely
// there. An answer's content is data, written as it came and never acted on.
//
// A question moves to the pending-acknowledgement set only after its file is
// renamed into place, or was already there, and the set is saved before the
// acknowledgement is posted. An answer for a session whose folder does not
// exist, and an unreadable answer that names its question, are logged and
// treated the same, so neither is handed over again to block the answers
// behind it. A file that cannot be written, or a folder or file that cannot be
// checked for any reason but not existing, is logged and left unacknowledged;
// pollAnswers then returns an error once it has acknowledged the rest, so the
// Poller backs off. Acknowledgements whose call failed stay pending and are
// repeated at the start of the next poll, even when nothing is open. A question
// open past the await timeout plus a margin is logged and dropped first, but an
// answer that still arrives for it is written and acknowledged as usual.
func (p *Poller) pollAnswers(ctx context.Context) error {
	for _, id := range p.Questions.Expire() {
		p.logRelay("dropped question %s: no answer came within the await timeout, so no agent is still waiting", id)
	}
	if err := p.Questions.Save(); err != nil {
		return err
	}

	if err := p.acknowledgePending(ctx); err != nil {
		return err
	}

	batch, err := p.Link.FetchAnswers(ctx)
	if err != nil {
		return err
	}

	for _, unreadable := range batch.Unreadable {
		p.logRelay("ignored an answer that is not a valid agent.answer (%s)", unreadable.Problem)
		if unreadable.QuestionID != "" {
			p.Questions.MoveToPendingAck(unreadable.QuestionID)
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
			p.Questions.MoveToPendingAck(id)
		}
	}

	if err := p.Questions.Save(); err != nil {
		return err
	}
	if err := p.acknowledgePending(ctx); err != nil {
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

	present, err := exists(session)
	if err != nil {
		return "", fmt.Errorf("check the session folder: %w", err)
	}
	if !present {
		p.logRelay("dropped the answer to question %s: session %s has no mailbox folder", questionID, answer.Payload.SessionID)
		return questionID, nil
	}

	written, err := exists(file)
	if err != nil {
		return "", fmt.Errorf("check the answer file: %w", err)
	}
	if written {
		return questionID, nil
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

// acknowledgePending posts every question in the pending-acknowledgement set,
// at most 100 to a request, and forgets the ones Dash returns as delivered or
// as ignored, saving the set after each request. Ids Dash did not take stay
// pending.
func (p *Poller) acknowledgePending(ctx context.Context) error {
	owed := p.Questions.PendingAck()
	for chunk := range slices.Chunk(owed, maxAcknowledged) {
		ack, err := p.Link.AckAnswers(ctx, chunk)
		if err != nil {
			return err
		}
		p.Questions.DropPendingAck(slices.Concat(ack.Delivered, ack.IgnoredIDs))
		if err := p.Questions.Save(); err != nil {
			return err
		}
	}
	return nil
}

// exists is false only when nothing is there: ENOENT, or ENOTDIR for a path
// through something that is not a folder. Any other failure to look is an
// error, never read as absent or present.
func exists(path string) (bool, error) {
	_, err := os.Stat(path)
	switch {
	case err == nil:
		return true, nil
	case errors.Is(err, os.ErrNotExist), errors.Is(err, syscall.ENOTDIR):
		return false, nil
	default:
		return false, err
	}
}
