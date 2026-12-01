package sampling

import (
	"context"
	"fmt"
	"io"
	"slices"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backlog"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const defaultSampleInterval = 30 * time.Second

// liveConfig is the config the bench currently follows, which Dash can change
// while the daemon runs.
type liveConfig struct {
	mu      sync.Mutex
	payload standards.BenchConfigV1Payload
}

func (l *liveConfig) set(payload standards.BenchConfigV1Payload) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.payload = payload
}

func (l *liveConfig) get() standards.BenchConfigV1Payload {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.payload
}

// Interval is how long to wait between samples: the config's, unless timing
// overrides it, and thirty seconds when the config names none.
func Interval(config standards.BenchConfigV1Payload, timing Timing) time.Duration {
	if timing.SampleInterval > 0 {
		return timing.SampleInterval
	}
	if config.SamplingIntervalSeconds > 0 {
		return time.Duration(config.SamplingIntervalSeconds) * time.Second
	}
	return defaultSampleInterval
}

func (s *Sampler) sampleInterval() time.Duration {
	return Interval(s.live.get(), s.timing)
}

func (s *Sampler) watchList() []string {
	return slices.Clone(s.live.get().WatchList)
}

// ConfigFetcher asks Dash for the bench's config, sending the ETag of the one
// held so an unchanged config costs no body.
type ConfigFetcher interface {
	FetchConfig(ctx context.Context, etag string) (dash.ConfigAnswer, error)
}

// ConfigPoller asks Dash for the bench's config again every Poll and hands each
// changed one to Changed. It says once when requests start failing and once when
// they recover. It is how the Sampler follows the config, and how a daemon that
// only forwards heartbeats refreshes the config it started from.
type ConfigPoller struct {
	Dash ConfigFetcher

	// ETag is the ETag of the config already held.
	ETag string

	// Poll is the time between requests. Default 60 seconds.
	Poll time.Duration

	// Changed is called with each config Dash sends that replaces the one held.
	Changed func(dash.ConfigAnswer)

	// Out receives the lines about requests failing and recovering. Nil discards them.
	Out io.Writer
}

// Run polls until ctx ends.
func (p *ConfigPoller) Run(ctx context.Context) {
	const kind = "config requests"
	var failing bool

	for sleep(ctx, orDefault(p.Poll, time.Minute)) {
		answer, err := p.Dash.FetchConfig(ctx, p.ETag)
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			if !failing {
				p.say("could not send %s, will try again: %v", kind, err)
			}
			failing = true
			continue
		}
		if failing {
			p.say("%s are reaching Dash again", kind)
		}
		failing = false

		if answer.NotModified {
			continue
		}
		p.ETag = answer.ETag
		if p.Changed != nil {
			p.Changed(answer)
		}
	}
}

func (p *ConfigPoller) say(format string, args ...any) {
	if p.Out != nil {
		_, _ = fmt.Fprintf(p.Out, format+"\n", args...)
	}
}

// runConfig follows the config Dash holds for the bench: the watch list at the
// next report and the interval at the next sample.
func (s *Sampler) runConfig(ctx context.Context) {
	s.configPoller.Run(ctx)
}

func (s *Sampler) configChanged(answer dash.ConfigAnswer) {
	s.live.set(answer.Config.Payload)
	if s.changed != nil {
		s.changed(answer)
	}
	s.backlog.Resize(backlog.CapacityFor(s.sampleInterval()))
	s.say("Dash changed the bench config: watching %d processes, sampling every %d seconds.",
		len(answer.Config.Payload.WatchList), int(s.sampleInterval()/time.Second))
}
