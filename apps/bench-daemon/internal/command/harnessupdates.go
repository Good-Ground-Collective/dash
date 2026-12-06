package command

import (
	"io"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/activity"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harnessupdate"
)

// harnessUpdater is the Updater `run` starts beside the rest, from the
// Daemon's HarnessUpdater: connected to Dash as this bench, told by the
// heartbeats the daemon forwards when an agent is at work, and writing to out.
// It is nil when the Daemon updates no harnesses.
func (d *Daemon) harnessUpdater(bench pairedBench, tracker *activity.Tracker, out io.Writer) *harnessupdate.Updater {
	if d.HarnessUpdater == nil {
		return nil
	}

	client, err := dash.New(bench.settings.APIURL, d.benchHTTPClient(bench))
	if err != nil {
		d.say("Harness updates are off: %v", err)
		return nil
	}

	updater := *d.HarnessUpdater
	updater.Link = benchLink{daemon: d, client: client, benchID: bench.settings.BenchID}
	updater.Activity = tracker
	updater.Out = out
	return &updater
}
