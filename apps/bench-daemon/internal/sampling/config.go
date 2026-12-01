package sampling

import (
	"context"
	"slices"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backlog"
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

// runConfig asks Dash for the bench's config again every poll, sending the
// ETag of the one it holds so an unchanged config costs no body, and follows a
// changed one: the watch list at the next report and the interval at the next
// sample.
func (s *Sampler) runConfig(ctx context.Context) {
	for sleep(ctx, s.timing.ConfigPoll) {
		answer, err := s.dash.FetchConfig(ctx, s.etag)
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			s.noteFailure("config requests", err)
			continue
		}
		s.noteSuccess("config requests")

		if answer.NotModified {
			continue
		}
		s.etag = answer.ETag
		s.live.set(answer.Config.Payload)
		s.backlog.Resize(backlog.CapacityFor(s.sampleInterval()))
		s.say("Dash changed the bench config: watching %d processes, sampling every %d seconds.",
			len(answer.Config.Payload.WatchList), int(s.sampleInterval()/time.Second))
	}
}
