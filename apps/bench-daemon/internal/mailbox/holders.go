package mailbox

import (
	"errors"
	"fmt"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// ErrRunMailbox marks a task run's mailbox that could not be looked into or
// written. A run can break its own mailbox, so this never slows the asking for
// everyone else.
var ErrRunMailbox = errors.New("the mailbox of a task run")

// Mailbox is one task run's mailbox root and the way to read and write it.
type Mailbox struct {
	Root  string
	Files files.FS
}

// RunMailboxes is the mailboxes task runs have of their own.
type RunMailboxes interface {
	// Of answers the mailboxes of runs that take the session's items, and a
	// function that lets them go. benchHolds says the bench-wide root has the
	// session. A mailbox that may have the session and cannot be checked is an
	// error that wraps ErrRunMailbox.
	Of(sessionID string, benchHolds bool) (mailboxes []Mailbox, release func(), err error)

	// Ended says whether the session belonged to a task run that has ended.
	Ended(sessionID string) (bool, error)

	// CacheAway writes the owner's "I'm away" flag for each live run.
	CacheAway(content []byte) error
}

// holder is a session's folder in one mailbox.
type holder struct {
	session string
	files   files.FS
	run     bool
}

// put writes the file, leaving one already there unless replace.
func (h holder) put(file string, content []byte, replace bool) error {
	err := h.write(file, content, replace)
	if err != nil && h.run {
		return fmt.Errorf("%w: %w", ErrRunMailbox, err)
	}
	return err
}

func (h holder) write(file string, content []byte, replace bool) error {
	if !replace {
		written, err := exists(h.files, file)
		if err != nil {
			return fmt.Errorf("check the file: %w", err)
		}
		if written {
			return nil
		}
	}
	return h.files.Write(file, content, answerMode)
}

// holders answers the mailboxes that have the session's folder, the bench-wide
// one and those of task runs. When the runs' cannot be found, the bench-wide
// one is still answered along with the error.
func (p *Poller) holders(sessionID string) (holders []holder, release func(), err error) {
	release = func() {}
	session, err := standards.SessionDirectory(p.Root, sessionID)
	if err != nil {
		return nil, release, err
	}
	benchHolds, err := exists(files.Host{}, session)
	if err != nil {
		return nil, release, fmt.Errorf("check the session folder: %w", err)
	}
	if benchHolds {
		holders = append(holders, holder{session: session, files: files.Host{}})
	}
	if p.Runs == nil {
		return holders, release, nil
	}

	mailboxes, release, err := p.Runs.Of(sessionID, benchHolds)
	if err != nil {
		return holders, func() {}, fmt.Errorf("find the task run of the session: %w", err)
	}
	for _, mailbox := range mailboxes {
		session, err := standards.SessionDirectory(mailbox.Root, sessionID)
		if err != nil {
			release()
			return nil, func() {}, err
		}
		holders = append(holders, holder{session: session, files: mailbox.Files, run: true})
	}
	return holders, release, nil
}
