package command

import (
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/missions"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runscope"
)

// gate is what one run's senders ask before they take a file.
func (r *runServer) gate(taskID string) *runscope.Gate {
	return &runscope.Gate{
		Read: func() (runscope.Scope, error) { return r.states.Scope(taskID) },
		Log: func(format string, args ...any) {
			r.log("task %s: "+format, append([]any{taskID}, args...)...)
		},
	}
}

// assignment is what the run's mission notes and status are worked from. A
// boxed run that has ended has no mission left to work on.
func (r *runServer) assignment(taskID string) func() (missions.Assignment, error) {
	return func() (missions.Assignment, error) {
		state, err := r.states.Current(taskID)
		assigned := missions.Assignment{Boxed: state.Boxed, Sessions: state.Sessions}
		if state.Mission != nil && !state.Ended() {
			assigned.Kind, assigned.ID = state.Mission.Kind, state.Mission.ID
			assigned.Repository, assigned.Clone = state.Mission.Repository, state.Mission.Clone
		}
		return assigned, err
	}
}
