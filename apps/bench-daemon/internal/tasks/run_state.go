package tasks

import (
	"context"
	"errors"
	"slices"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
)

var (
	errNoRunStates      = errors.New("this bench has nowhere to keep the run's state")
	errSharedRootsBoxed = errors.New("the chat's session is in the bench-wide state folders, which no container is given")
)

// openStateRoots answers the environment with the run's own state roots, which
// the runner gets in place of the bench-wide ones. A chat an earlier version of
// the daemon started keeps the bench-wide ones until it ends, since its
// session's files and heartbeat numbering are there. It never falls back to
// them for any other run.
func (t *taskRun) openStateRoots(ctx context.Context, environment Environment) (Environment, error) {
	s := t.supervisor
	if s.States == nil {
		return environment, errNoRunStates
	}
	shared, err := t.keepsSharedRoots()
	if err != nil {
		return environment, err
	}
	if shared && t.boxed {
		return environment, errSharedRootsBoxed
	}
	if shared {
		s.say("task %s: the chat was started by an earlier version of the daemon, so it keeps the bench-wide state folders", t.assigned.TaskID)
		return environment, nil
	}

	open := s.States.Open
	if t.boxed {
		open = s.States.OpenBoxed
	}
	state, err := open(t.assigned.TaskID)
	if err != nil {
		return environment, err
	}
	t.stateRoots = &state
	if !t.adoptSession(t.sessionID) {
		t.sessionID = ""
	}
	t.assignMission(context.WithoutCancel(ctx))

	environment.Boxed = state.Boxed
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

// adoptSession has the answers and stops for the session brought to the run's
// own mailbox, and says whether the run may take the session as its own. A run
// on the host always may. A boxed run may not take one that is refused, or that
// could not be recorded, so its id must go nowhere.
func (t *taskRun) adoptSession(sessionID string) bool {
	if t.stateRoots == nil || sessionID == "" {
		return true
	}
	bind := t.supervisor.States.Bind
	if named := t.assigned.ResumeSessionID; named != nil && *named == sessionID {
		bind = t.supervisor.States.BindNamed
	}
	err := bind(t.assigned.TaskID, sessionID)
	switch {
	case errors.Is(err, runstate.ErrSessionRefused):
		if !t.refusedSession {
			t.supervisor.say("task %s: not taking the session %q: %v", t.assigned.TaskID, sessionID, err)
		}
		t.refusedSession = true
	case err != nil:
		t.supervisor.say("task %s: could not record the run's session: %v", t.assigned.TaskID, err)
	}
	return err == nil || !t.stateRoots.Boxed
}

// reportedSession answers the session id of an idle or result line, or "" when
// a boxed run may not take it.
func (t *taskRun) reportedSession(sessionID string) string {
	if t.stateRoots == nil || !t.stateRoots.Boxed || t.adoptSession(sessionID) {
		return sessionID
	}
	return ""
}

// assignMission records the mission the task was assigned, with the owner's
// clone it is worked on from.
func (t *taskRun) assignMission(ctx context.Context) {
	s := t.supervisor
	var mission *runstate.Mission
	if assigned := t.assigned.Mission; assigned != nil {
		mission = &runstate.Mission{Kind: string(assigned.Scope), ID: assigned.ID}
		if t.assigned.Repository != nil {
			mission.Repository = *t.assigned.Repository
		}
		chats, err := s.Workspaces.Sessions(ctx)
		if err != nil {
			s.say("task %s: could not read the clone of the mission: %v", t.assigned.TaskID, err)
		}
		for _, chat := range chats {
			if chat.TaskID == t.assigned.TaskID {
				mission.Clone = chat.Clone
			}
		}
	}
	if err := s.States.Assign(t.assigned.TaskID, mission); err != nil {
		s.say("task %s: could not record the run's mission: %v", t.assigned.TaskID, err)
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
// as a chat. A ledger that cannot be read ends nothing. A boxed run's state ends
// only once its containers are known to be gone.
func (s *Supervisor) settleRunState(ctx context.Context, taskID string) {
	if s.States == nil {
		return
	}
	chats, err := s.Workspaces.Sessions(context.WithoutCancel(ctx))
	if err != nil {
		s.say("could not read the chats the bench keeps: %v", err)
		return
	}
	if slices.ContainsFunc(chats, func(chat LedgerEntry) bool { return chat.TaskID == taskID && !chat.endedInDash() }) {
		return
	}
	state, held, err := s.States.State(taskID)
	if err != nil {
		s.say("task %s: %v", taskID, err)
		return
	}
	if held && state.Boxed && !state.Ended() {
		s.endBoxedState(ctx, taskID)
		return
	}
	s.endState(taskID)
}

func (s *Supervisor) endState(taskID string) {
	if err := s.States.End(taskID); err != nil {
		s.say("task %s: %v", taskID, err)
	}
}
