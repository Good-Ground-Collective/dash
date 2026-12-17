package mailbox

import (
	"context"
	"errors"
	"fmt"
	"os"
	"slices"
	"syscall"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	maxAcknowledged = 100
	answerMode      = 0o600
)

// pollInbox acknowledges what is still owed, fetches the answers, artifact
// statuses and artifact comments Dash holds, writes each into its session's
// inbox under the file name Dash gave it and acknowledges the ones now safely
// there. An item's content is data, written as it came and never acted on.
//
// An answer or comment is written once; one already in the inbox is left as it
// is. An artifact status replaces the file of the same name, so the newest
// status for an artifact version is the one the agent reads.
//
// An item moves to the pending-acknowledgement set only after its file is
// renamed into place, or was already there, and the set is saved before the
// acknowledgement is posted. An item for a session whose folder does not
// exist, and an unreadable item that names an id, are logged and treated the
// same, so neither is handed over again to block the items behind it. An item
// with a file name the inbox does not take is logged and skipped. A file that
// cannot be written, or a folder or file that cannot be checked for any reason
// but not existing, is logged and left unacknowledged; pollInbox then returns
// an error once it has acknowledged the rest, so the Poller backs off.
// Acknowledgements whose call failed stay pending and are repeated at the
// start of the next poll, even when nothing is open. A question open past the
// await timeout plus a margin is logged and dropped first, but an answer that
// still arrives for it is written and acknowledged as usual. An artifact
// status that has been handled, also one for a session whose folder is gone,
// ends the wait for its verdict.
func (p *Poller) pollInbox(ctx context.Context) error {
	for _, id := range p.Questions.Expire() {
		p.logRelay("dropped question %s: no answer came within the await timeout, so no agent is still waiting", id)
	}
	if err := p.Questions.Save(); err != nil {
		return err
	}

	if err := p.acknowledgePending(ctx); err != nil {
		return err
	}

	batch, err := p.Link.FetchInbox(ctx)
	if err != nil {
		return err
	}

	for _, unreadable := range batch.Unreadable {
		p.logRelay("ignored an inbox item that is not a valid answer, status or comment (%s)", unreadable.Problem)
		if unreadable.AckID != "" {
			p.Questions.MoveToPendingAck(unreadable.AckID)
		}
	}

	unwritten := 0
	for _, item := range batch.Items {
		id, err := p.settle(item)
		if err != nil {
			unwritten++
			p.logRelay("could not write the inbox file %s of session %s, will try again: %v", item.FileName, item.SessionID, err)
			continue
		}
		if id != "" {
			p.Questions.MoveToPendingAck(id)
		}
		if key, isStatus := verdictKeyOfStatusFile(item.FileName); isStatus {
			p.Questions.VerdictArrived(key)
		}
	}

	if err := p.Questions.Save(); err != nil {
		return err
	}
	if err := p.acknowledgePending(ctx); err != nil {
		return err
	}
	if unwritten > 0 {
		return fmt.Errorf("could not write %d inbox items into their inboxes", unwritten)
	}
	return nil
}

// settle writes one inbox item, replacing an existing file only for an item
// that supersedes it, and answers with the id to acknowledge: the item's, or
// empty when it can only be logged.
func (p *Poller) settle(item dash.InboxItem) (string, error) {
	session, err := standards.SessionDirectory(p.Root, item.SessionID)
	if err != nil {
		p.logRelay("ignored the inbox file %s: %v", item.FileName, err)
		return item.AckID, nil
	}
	file, err := standards.InboxFile(session, item.FileName)
	if err != nil {
		p.logRelay("ignored the inbox file %s of session %s: %v", item.FileName, item.SessionID, err)
		return "", nil
	}

	present, err := exists(session)
	if err != nil {
		return "", fmt.Errorf("check the session folder: %w", err)
	}
	if !present {
		p.logRelay("dropped the inbox file %s: session %s has no mailbox folder", item.FileName, item.SessionID)
		return item.AckID, nil
	}

	if !item.Supersedes {
		written, err := exists(file)
		if err != nil {
			return "", fmt.Errorf("check the inbox file: %w", err)
		}
		if written {
			return item.AckID, nil
		}
	}

	if err := atomicfile.Write(file, item.Envelope, answerMode); err != nil {
		return "", err
	}
	return item.AckID, nil
}

// acknowledgePending posts every id in the pending-acknowledgement set, at
// most 100 to a request, and forgets the ones Dash returns as delivered or as
// ignored, saving the set after each request. Ids Dash did not take stay
// pending.
func (p *Poller) acknowledgePending(ctx context.Context) error {
	owed := p.Questions.PendingAck()
	for chunk := range slices.Chunk(owed, maxAcknowledged) {
		ack, err := p.Link.AckInbox(ctx, chunk)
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
