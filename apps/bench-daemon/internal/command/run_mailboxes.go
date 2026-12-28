package command

import (
	"errors"
	"fmt"
	"io/fs"
	"path/filepath"
	"slices"
	"syscall"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// runMailboxes finds the task runs that take a session's answers and stops.
type runMailboxes struct{ states *runstate.Store }

// Of answers the mailbox of the run bound to the session, when it has the
// session's folder. A session no run is bound to, and the bench-wide root lacks,
// is looked for in every run's mailbox, except a boxed run's, which has only the
// sessions bound to it. A run that cannot be checked is an
// error only when no other has the session.
func (m runMailboxes) Of(sessionID string, benchHolds bool) ([]mailbox.Mailbox, func(), error) {
	release := func() {}
	candidates, err := m.candidates(sessionID, benchHolds)
	if err != nil {
		return nil, release, err
	}

	var unchecked []error
	for _, state := range candidates {
		confined, err := openHolding(state, sessionID)
		if err != nil {
			unchecked = append(unchecked, fmt.Errorf("task %s: %w", state.TaskID, err))
			continue
		}
		if confined != nil {
			found := []mailbox.Mailbox{{Root: state.MailboxRoot(), Files: confined}}
			return found, func() { _ = confined.Close() }, nil
		}
	}
	if len(unchecked) > 0 {
		return nil, release, fmt.Errorf("%w: %w", mailbox.ErrRunMailbox, errors.Join(unchecked...))
	}
	return nil, release, nil
}

// openHolding opens the run's folder when its mailbox has the session's. It
// answers nil with no error when nothing is there. For a session the run is not
// bound to, a link or a file in place of a folder also means the run does not
// have it, or a run could hold up every item nobody here takes.
func openHolding(state runstate.State, sessionID string) (*files.Confined, error) {
	session, err := standards.SessionDirectory(state.MailboxRoot(), sessionID)
	if err != nil {
		return nil, err
	}
	confined, err := files.OpenConfined(state.Dir)
	bound := state.Holds(sessionID)
	if errors.Is(err, fs.ErrNotExist) || !bound && errors.Is(err, files.ErrNotFolder) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	find := findUnbound
	if bound {
		find = findBound
	}
	found, err := find(confined, session)
	if err != nil || !found {
		_ = confined.Close()
		return nil, err
	}
	return confined, nil
}

func findBound(confined *files.Confined, session string) (bool, error) {
	info, err := confined.Stat(session)
	if errors.Is(err, fs.ErrNotExist) || errors.Is(err, syscall.ENOTDIR) {
		return false, nil
	}
	return err == nil && info.IsDir(), err
}

// findUnbound takes only a session folder reached without a link, whose inbox,
// if it has one, is a folder too.
func findUnbound(confined *files.Confined, session string) (bool, error) {
	err := confined.CheckFolder(session)
	if err == nil {
		err = confined.CheckFolder(filepath.Join(session, "inbox"))
		if errors.Is(err, fs.ErrNotExist) {
			return true, nil
		}
	}
	if errors.Is(err, fs.ErrNotExist) || errors.Is(err, files.ErrNotFolder) {
		return false, nil
	}
	return err == nil, err
}

func (m runMailboxes) candidates(sessionID string, benchHolds bool) ([]runstate.State, error) {
	holder, bound, err := m.states.Holder(sessionID)
	if err != nil || bound {
		return []runstate.State{holder}, err
	}
	ended, err := m.states.SessionEnded(sessionID)
	if err != nil || ended || benchHolds {
		return nil, err
	}
	states, err := m.states.States()
	return slices.DeleteFunc(states, func(state runstate.State) bool { return state.Boxed && !state.Holds(sessionID) }), err
}

// Ended says whether the session belonged to a task run that has ended.
func (m runMailboxes) Ended(sessionID string) (bool, error) { return m.states.SessionEnded(sessionID) }

// CacheAway writes the owner's "I'm away" flag for each run that goes on.
func (m runMailboxes) CacheAway(content []byte) error {
	states, err := m.states.States()
	if err != nil {
		return err
	}
	var failures []error
	for _, state := range states {
		if state.Ended() {
			continue
		}
		confined, err := files.OpenConfined(state.Dir)
		if err != nil {
			failures = append(failures, fmt.Errorf("task %s: %w", state.TaskID, err))
			continue
		}
		away := heartbeats.Dir{Root: state.HooksRoot()}.AwayCache()
		if err := confined.Write(away, content, 0o600); err != nil {
			failures = append(failures, fmt.Errorf("task %s: %w", state.TaskID, err))
		}
		_ = confined.Close()
	}
	return errors.Join(failures...)
}
