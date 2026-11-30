package command

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
)

// Serve loads the pairing, checks that Dash accepts the bench's key by
// fetching the bench's config, and then keeps running until ctx is cancelled,
// so a service manager that restarts an exited daemon does not restart it in a
// loop. While it runs it forwards the agents' heartbeats from the hooks'
// outbox to Dash, so the hooks' own relay stands down. Sampling builds on this.
func (d *Daemon) Serve(ctx context.Context) error {
	bench, err := d.loadPairedBench()
	if err != nil {
		return err
	}

	config, err := d.fetchConfig(ctx, bench)
	if err != nil {
		return err
	}

	d.say(
		"Connected to %s as bench %q: watching %d processes, sampling every %d seconds, forwarding heartbeats from %s.",
		bench.settings.APIURL, bench.settings.BenchID,
		len(config.Payload.WatchList), config.Payload.SamplingIntervalSeconds,
		d.HooksState.Root,
	)

	return d.forwardHeartbeats(ctx, bench)
}

// forwardHeartbeats sends the hooks' outbox to Dash under the bench's key until
// ctx is cancelled. The key is read from the keychain for every batch, so a
// bench paired again while the daemon runs is picked up. A Daemon with no
// HooksState has nothing to forward and waits for ctx.
func (d *Daemon) forwardHeartbeats(ctx context.Context, bench pairedBench) error {
	if d.HooksState.Root == "" {
		<-ctx.Done()
		return nil
	}

	client, err := dash.New(bench.settings.APIURL, d.HTTPClient)
	if err != nil {
		return fmt.Errorf("config file: %w", err)
	}
	reporter := heartbeats.ReporterName(d.HooksConfigPath, bench.settings.BenchID)

	forwarder := &heartbeats.Forwarder{
		Dir: d.HooksState,
		Out: d.Out,
		Send: func(ctx context.Context, batch []json.RawMessage) ([]dash.HeartbeatResult, error) {
			current, err := d.loadPairedBench()
			if err != nil {
				return nil, err
			}
			return client.SendHeartbeats(ctx, reporter, current.key, batch)
		},
	}
	return forwarder.Run(ctx)
}
