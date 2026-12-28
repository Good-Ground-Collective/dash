package runstate

import (
	"errors"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runscope"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// ErrNoRun means the task has no run.
var ErrNoRun = errors.New("the task has no run")

// Current is State of a task that must have a run, and ErrNoRun when it has
// none.
func (s *Store) Current(taskID string) (State, error) {
	state, held, err := s.State(taskID)
	if err == nil && !held {
		err = ErrNoRun
	}
	return state, err
}

// Scope is whose files the task's run may leave, as the ledger has it now.
func (s *Store) Scope(taskID string) (runscope.Scope, error) {
	state, err := s.Current(taskID)
	scope := runscope.Scope{Boxed: state.Boxed, TaskID: state.TaskID, Sessions: state.Sessions}
	if mission := state.Mission; mission != nil {
		if key, ok := standards.MissionScopeKeyOf(mission.Kind, mission.ID, mission.Repository); ok {
			scope.Mission = &key
		}
	}
	return scope, err
}
