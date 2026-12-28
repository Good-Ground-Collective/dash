package command

import (
	"errors"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/missions"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runscope"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
)

var errNoRun = errors.New("the task has no run")

// gate is what one run's senders ask before they take a file.
func (r *runServer) gate(taskID string) *runscope.Gate {
	return &runscope.Gate{
		Read: runScope(r.states, taskID),
		Log: func(format string, args ...any) {
			r.log("task %s: "+format, append([]any{taskID}, args...)...)
		},
	}
}

func currentRun(states *runstate.Store, taskID string) (runstate.State, error) {
	state, held, err := states.State(taskID)
	if err == nil && !held {
		err = errNoRun
	}
	return state, err
}

func runScope(states *runstate.Store, taskID string) func() (runscope.Scope, error) {
	return func() (runscope.Scope, error) {
		state, err := currentRun(states, taskID)
		return runscope.Scope{Boxed: state.Boxed, TaskID: state.TaskID, Sessions: state.Sessions}, err
	}
}

// assignment is what the run's mission notes and status are worked from. A
// boxed run that has ended has no mission left to work on.
func (r *runServer) assignment(taskID string) func() (missions.Assignment, error) {
	return func() (missions.Assignment, error) {
		state, err := currentRun(r.states, taskID)
		assigned := missions.Assignment{Boxed: state.Boxed, Sessions: state.Sessions}
		if state.Mission != nil && !state.Ended() {
			assigned.Kind, assigned.ID = state.Mission.Kind, state.Mission.ID
			assigned.Repository, assigned.Clone = state.Mission.Repository, state.Mission.Clone
		}
		return assigned, err
	}
}
