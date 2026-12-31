package command

import (
	"io"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backlog"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sampling"
)

func (d *Daemon) reportsBench() bool {
	return d.Host != nil && d.Meter != nil && d.Watcher != nil && d.Finder != nil
}

// newSampler builds the sampler that reports this bench to Dash as host
// describes it, starting from the config Dash just sent, and tells out what
// it has to say. A backlog file that cannot be opened is not fatal: the daemon
// says so and keeps the samples in memory, which only loses them if it
// restarts during an outage.
func (d *Daemon) newSampler(bench pairedBench, answer dash.ConfigAnswer, host sampling.Host, out io.Writer) (*sampling.Sampler, error) {
	client, err := dash.New(bench.settings.APIURL, d.benchHTTPClient(bench))
	if err != nil {
		return nil, err
	}

	capacity := backlog.CapacityFor(sampling.Interval(answer.Config.Payload, d.Timing))
	held, err := backlog.Open(d.BacklogPath, capacity)
	if err != nil {
		d.say("Could not open the metrics backlog, keeping samples in memory only: %v", err)
		held, err = backlog.Open("", capacity)
		if err != nil {
			return nil, err
		}
	}

	var benchChanged <-chan struct{}
	if d.FolderTests != nil {
		benchChanged = d.FolderTests.Tested()
	}

	return sampling.New(sampling.Options{
		Host:    host,
		Meter:   d.Meter,
		Watcher: d.Watcher,
		Finder:  d.Finder,
		Dash:    benchLink{daemon: d, client: client, benchID: bench.settings.BenchID},
		Backlog: held,
		Config:  answer.Config.Payload,
		ETag:    answer.ETag,

		BenchChanged: benchChanged,

		ConfigChanged: func(changed dash.ConfigAnswer) { d.cacheConfig(out, bench, changed) },
		Out:           out,
		Timing:        d.Timing,
	}), nil
}
