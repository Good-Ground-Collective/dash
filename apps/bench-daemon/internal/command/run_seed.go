package command

import (
	"fmt"
	"io"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/activity"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runscope"
)

// seedRunActivity adds what the agents of task runs were doing to the tracker.
func (d *Daemon) seedRunActivity(tracker *activity.Tracker, out io.Writer) {
	store := d.runStates()
	if store == nil {
		return
	}
	states, err := store.States()
	if err != nil {
		_, _ = fmt.Fprintf(out, "could not read the state folders of task runs: %v\n", err)
	}
	for _, state := range states {
		confined, err := files.OpenConfined(state.Dir)
		if err != nil {
			continue
		}
		gate := &runscope.Gate{Read: func() (runscope.Scope, error) { return store.Scope(state.TaskID) }}
		history, err := heartbeats.Dir{Root: state.HooksRoot(), Files: confined, Gate: gate}.History()
		if err != nil {
			_, _ = fmt.Fprintf(out, "task %s: could not read all of its outbox: %v\n", state.TaskID, err)
		}
		tracker.Observe(history)
		_ = confined.Close()
	}
}
