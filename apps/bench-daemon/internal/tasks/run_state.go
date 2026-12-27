package tasks

import (
	"context"
	"errors"
	"slices"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
)

var errNoRunStates = errors.New("this bench has nowhere to keep the run's state")

// openStateRoots answers the environment with the run's own state roots, which
// the runner gets in place of the bench-wide ones. A chat an earlier version of
// the daemon started keeps the bench-wide ones until it ends, since its
// session's files and heartbeat numbering are there. It never falls back to
// them for any other run.
func (t *taskRun) openStateRoots(environment Environment) (Environment, error) {
	s := t.supervisor
	if s.States == nil {
		return environment, errNoRunStates
	}
	shared, err := t.keepsSharedRoots()
	if err != nil {
		return environment, err
	}
	if shared {
		s.say("task %s: the chat was started by an earlier version of the daemon, so it keeps the bench-wide state folders", t.assigned.TaskID)
		return environment, nil
	}

	state, err := s.States.Open(t.assigned.TaskID)
	if err != nil {
		return environment, err
	}
	t.stateRoots = &state
	t.bindSession()

	environment.AgenticStateDir, environment.DashStateDir = state.MailboxRoot(), state.HooksRoot()
	return environment, nil
}

// keepsSharedRoots says whether the run is a chat that has a session, by the
// ledger's record or Dash's, and never had roots of its own.
func (t *taskRun) keepsSharedRoots() (bool, error) {
	session := t.recordedSession
	if t.assigned.ResumeSessionID != nil {
		session = *t.assigned.ResumeSessionID
	}
	if !t.isChat() || session == "" {
		return false, nil
	}

	_, has, err := t.supervisor.States.State(t.assigned.TaskID)
	if err != nil || has {
		return false, err
	}
	removed, err := t.supervisor.States.SessionEnded(session)
	return !removed, err
}

// bindSession has the answers and stops for the run's session brought to the
// run's own mailbox.
func (t *taskRun) bindSession() {
	if t.stateRoots == nil || t.sessionID == "" {
		return
	}
	if err := t.supervisor.States.Bind(t.assigned.TaskID, t.sessionID); err != nil {
		t.supervisor.say("task %s: could not record the run's session: %v", t.assigned.TaskID, err)
	}
}

// maskWaiting masks what the run left waiting in the mailbox it was given.
func (t *taskRun) maskWaiting(mailboxRoot string) error {
	if t.stateRoots == nil {
		return t.supervisor.Masker.MaskWaiting(mailboxRoot)
	}
	confined, err := files.OpenConfined(t.stateRoots.Dir)
	if err != nil {
		return err
	}
	defer func() { _ = confined.Close() }()
	return t.supervisor.Masker.MaskWaitingIn(confined, mailboxRoot)
}

// settleRunStates ends the state of every task that is neither running nor a
// chat the workspaces keep for a resume.
func (s *Supervisor) settleRunStates(ctx context.Context) {
	if s.States == nil {
		return
	}
	states, err := s.States.States()
	if err != nil {
		s.say("could not read the state folders of task runs: %v", err)
		return
	}
	for _, state := range states {
		if !state.Ended() && !s.isRunning(state.TaskID) {
			s.settleRunState(ctx, state.TaskID)
		}
	}
}

// settleRunState ends the task's state unless the workspaces' ledger keeps it
// as a chat. A ledger that cannot be read ends nothing.
func (s *Supervisor) settleRunState(ctx context.Context, taskID string) {
	if s.States == nil {
		return
	}
	chats, err := s.Workspaces.Sessions(context.WithoutCancel(ctx))
	if err != nil {
		s.say("could not read the chats the bench keeps: %v", err)
		return
	}
	if slices.ContainsFunc(chats, func(chat LedgerEntry) bool { return chat.TaskID == taskID }) {
		return
	}
	if err := s.States.End(taskID); err != nil {
		s.say("task %s: %v", taskID, err)
	}
}
