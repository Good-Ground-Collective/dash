package command

import (
	"context"
	"errors"
	"fmt"
	"os"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

// Status says whether this bench is paired and whether Dash accepts its key,
// without printing the key. It also says whether the service is installed and
// where its logs go. It returns an error unless the bench is paired and
// Dash is reachable with its key.
func (d *Daemon) Status(ctx context.Context) error {
	d.reportService()
	d.reportUpdates()

	bench, err := d.loadPairedBench(ctx)
	if errors.Is(err, ErrNotPaired) {
		d.say("Not paired. Run `bench-daemon pair --api-url <url>` to pair with Dash.")
		return err
	}
	if err != nil {
		return err
	}

	d.say("Paired as bench %q with %s.", bench.settings.BenchID, bench.settings.APIURL)
	d.say("The key is %s.", d.Keys.Location())
	d.reportHeartbeats(bench)
	d.reportSampling()

	_, err = d.fetchConfig(ctx, bench)
	if errors.Is(err, dash.ErrKeyRejected) {
		d.say("Dash rejected the key. Run `bench-daemon pair` again to get a new one.")
		return err
	}
	if err != nil {
		d.say("Could not reach Dash.")
		return err
	}

	d.say("Dash is reachable and accepts the key.")
	return nil
}

func (d *Daemon) fetchConfig(ctx context.Context, bench pairedBench) (dash.ConfigAnswer, error) {
	client, err := dash.New(bench.settings.APIURL, d.benchHTTPClient(bench))
	if err != nil {
		return dash.ConfigAnswer{}, fmt.Errorf("config file: %w", err)
	}
	return client.FetchBenchConfigIfChanged(ctx, bench.settings.BenchID, bench.key, d.OS, "")
}

func (d *Daemon) reportSampling() {
	if d.BacklogPath == "" {
		return
	}
	d.say("Metrics wait in %s while Dash is unreachable.", d.BacklogPath)
}

func (d *Daemon) reportHeartbeats(bench pairedBench) {
	if d.HooksState.Root == "" {
		return
	}
	d.say("Forwarding heartbeats from %s, reporting as %q.", d.HooksState.Root, d.reporterName(bench.settings.BenchID))
	if _, err := os.Stat(d.HooksState.ServiceMarker()); err == nil {
		d.say("The hooks' own relay is off while the service is installed; heartbeats wait in the outbox for the daemon.")
	}
}

func (d *Daemon) reportService() {
	if d.Service == nil {
		if d.ServiceErr != nil {
			d.say("Service unavailable: %v.", d.ServiceErr)
		}
		return
	}
	if !d.Service.Installed() {
		d.say("Service not installed. Run `bench-daemon install` to start the daemon at boot.")
		return
	}
	d.say("Service installed at %s. Logs: %s.", d.Service.Definition.UnitPath(), d.Service.Definition.LogLocation())
}
