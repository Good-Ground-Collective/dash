package command

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"sync"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sampling"
)

// Serve loads the pairing, checks that Dash accepts the bench's key by
// fetching the bench's config, and then keeps running until ctx is cancelled,
// so a service manager that restarts an exited daemon does not restart it in a
// loop. While it runs it forwards the agents' heartbeats from the hooks'
// outbox to Dash, so the hooks' own relay stands down, and reports the bench's
// description, metrics, watched processes and harnesses. The two run apart:
// neither waits on the other's trouble with Dash.
func (d *Daemon) Serve(ctx context.Context) error {
	bench, err := d.loadPairedBench()
	if err != nil {
		return err
	}

	answer, err := d.fetchConfig(ctx, bench)
	if err != nil {
		return err
	}
	config := answer.Config.Payload

	d.say(
		"Connected to %s as bench %q: watching %d processes, sampling every %d seconds, forwarding heartbeats from %s.",
		bench.settings.APIURL, bench.settings.BenchID,
		len(config.WatchList), config.SamplingIntervalSeconds,
		d.HooksState.Root,
	)

	if !d.reportsBench() {
		return d.forwardHeartbeats(ctx, bench, d.Out)
	}

	out := &sharedWriter{w: d.Out}
	sampler, err := d.newSampler(bench, answer, out)
	if err != nil {
		return err
	}
	return d.serveAll(ctx, bench, sampler, out)
}

// serveAll runs the sampler beside the heartbeat forwarder. If either stops
// early the other is stopped too, and serveAll returns once both have.
func (d *Daemon) serveAll(ctx context.Context, bench pairedBench, sampler *sampling.Sampler, out io.Writer) error {
	running, stop := context.WithCancel(ctx)
	defer stop()

	var sampled sync.WaitGroup
	sampled.Go(func() {
		_ = sampler.Run(running)
		stop()
	})

	err := d.forwardHeartbeats(running, bench, out)
	stop()
	sampled.Wait()
	return err
}

// forwardHeartbeats sends the hooks' outbox to Dash under the bench's key until
// ctx is cancelled. The key is read from the keychain for every batch, so a
// bench paired again while the daemon runs is picked up. A Daemon with no
// HooksState has nothing to forward and waits for ctx.
func (d *Daemon) forwardHeartbeats(ctx context.Context, bench pairedBench, out io.Writer) error {
	if d.HooksState.Root == "" {
		<-ctx.Done()
		return nil
	}

	client, err := dash.New(bench.settings.APIURL, d.HTTPClient)
	if err != nil {
		return fmt.Errorf("config file: %w", err)
	}
	reporter := d.reporterName(bench.settings.BenchID)

	forwarder := &heartbeats.Forwarder{
		Dir: d.HooksState,
		Out: out,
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
