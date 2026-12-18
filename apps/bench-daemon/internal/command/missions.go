package command

import (
	"context"
	"io"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/activity"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/missions"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// missionReporter is the Daemon's Reporter connected to this run: the scope
// records the hooks write, the sessions the tracker sees at work, the claim,
// and Dash under the bench's key, read from the keychain for every message. It
// is nil when the Daemon reports no mission status.
func (d *Daemon) missionReporter(client *dash.Client, reporterName string, tracker *activity.Tracker, holding *mailbox.Holding, out io.Writer) *missions.Reporter {
	if d.Missions == nil {
		return nil
	}

	reporter := *d.Missions
	reporter.Records = d.HooksState.Missions()
	reporter.Sessions = tracker
	reporter.Holding = holding
	reporter.Out = out
	reporter.RelayLog = d.HooksState.WriteRelayLog
	reporter.Send = func(ctx context.Context, message standards.MissionStatusV1) error {
		current, err := d.loadPairedBench(ctx)
		if err != nil {
			return err
		}
		return client.ReportMission(ctx, reporterName, current.key, message)
	}
	return &reporter
}

// missionMemoryKeeper is the Daemon's MemoryKeeper connected to this run: the
// scope records the hooks write, the sessions the tracker sees at work, the
// claim, and Dash under the bench's key through link. It is nil when the
// Daemon keeps no mission memory.
func (d *Daemon) missionMemoryKeeper(link benchLink, tracker *activity.Tracker, holding *mailbox.Holding, out io.Writer) *missions.MemoryKeeper {
	if d.MissionMemory == nil {
		return nil
	}

	keeper := *d.MissionMemory
	keeper.Records = d.HooksState.Missions()
	keeper.Dir = d.HooksState.MissionMemory()
	keeper.Sessions = tracker
	keeper.Holding = holding
	keeper.Fetch = link.FetchMissionMemory
	keeper.Out = out
	keeper.RelayLog = d.HooksState.WriteRelayLog
	return &keeper
}
