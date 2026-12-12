package command

import (
	"context"
	"io"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/activity"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harnessupdate"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/selfupdate"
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
	updater.Daemon = ownUpdates{daemon: d}
	updater.Restart = d.restart
	return &updater
}

// ownUpdates is the bench daemon's self-update as the harness updater's
// bench-daemon action runs it: right away, whatever autoUpdate says.
type ownUpdates struct {
	daemon *Daemon
}

func (o ownUpdates) RunsAsService() bool {
	return o.daemon.runsAsService() && o.daemon.restart != nil
}

func (o ownUpdates) Update(ctx context.Context) (harnessupdate.DaemonUpdate, error) {
	updater := o.daemon.Updater
	check, err := updater.Update(ctx)
	if err != nil {
		return harnessupdate.DaemonUpdate{}, err
	}
	if check.Outcome == selfupdate.OutcomeUpdated {
		return harnessupdate.DaemonUpdate{Version: check.Latest, Replaced: true}, nil
	}
	return harnessupdate.DaemonUpdate{Version: updater.Current}, nil
}
