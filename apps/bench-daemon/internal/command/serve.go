package command

import "context"

// Serve loads the pairing and checks that Dash accepts the bench's key by
// fetching the bench's config. Sampling and reporting build on this.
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
		"Connected to %s as bench %q: watching %d processes, sampling every %d seconds.",
		bench.settings.APIURL, bench.settings.BenchID,
		len(config.Payload.WatchList), config.Payload.SamplingIntervalSeconds,
	)
	return nil
}
