// Package sampling is how a bench tells Dash what it is doing: what the
// machine is, how busy it is, how the watched processes are doing and which
// harnesses are installed. It reads each of those from a collector, sends them
// to Dash on their own schedules, and keeps metrics samples while Dash is
// unreachable so the bench's history has no gap when it comes back.
package sampling

import (
	"context"
	"io"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backlog"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// Host describes the bench.
type Host interface {
	Info(ctx context.Context) (standards.BenchInfoV1Payload, error)
}

// Meter takes one sample of the bench's resource use.
type Meter interface {
	Measure(ctx context.Context) (standards.BenchMetricsV1Payload, error)
}

// Watcher reports how the processes with the given names are doing.
type Watcher interface {
	Watch(ctx context.Context, names []string) (standards.BenchProcessesV1Payload, error)
}

// Finder looks for the harnesses installed on the bench.
type Finder interface {
	Find(ctx context.Context) (standards.BenchHarnessesV1Payload, error)
}

// Dash is the bench's link to Dash, signed with the bench's key.
type Dash interface {
	ReportInfo(ctx context.Context, message standards.BenchInfoV1) error
	ReportMetrics(ctx context.Context, message standards.BenchMetricsV1) (dash.MetricsOutcome, error)
	ReportProcesses(ctx context.Context, message standards.BenchProcessesV1) error
	ReportHarnesses(ctx context.Context, message standards.BenchHarnessesV1) error
	FetchConfig(ctx context.Context, etag string) (dash.ConfigAnswer, error)
}

// Timing says how often each kind of report is made. A zero value takes its default.
type Timing struct {
	// SampleInterval replaces the sampling interval in the config Dash sends.
	SampleInterval time.Duration

	// ConfigPoll is how often the config is fetched again. Default 60 seconds.
	ConfigPoll time.Duration

	// HarnessRecheck is how often harness versions are read again. Default one hour.
	HarnessRecheck time.Duration

	// InfoCheck is how often the bench is described again, to notice a change. Default 5 minutes.
	InfoCheck time.Duration

	// MinBackoff and MaxBackoff bound the wait between attempts while Dash is
	// unreachable. Default one second and five minutes.
	MinBackoff time.Duration
	MaxBackoff time.Duration
}

// Options is what a Sampler needs.
type Options struct {
	Host    Host
	Meter   Meter
	Watcher Watcher
	Finder  Finder
	Dash    Dash

	// Backlog holds the metrics samples Dash has not yet answered for.
	Backlog *backlog.Buffer

	// Config and ETag are the bench config the daemon already holds.
	Config standards.BenchConfigV1Payload
	ETag   string

	// ConfigChanged, when set, is called with each config Dash sends that
	// replaces the one held, such as to keep it for the next start.
	ConfigChanged func(dash.ConfigAnswer)

	// BenchChanged, when set, receives when the bench should be described again
	// without waiting for the next check.
	BenchChanged <-chan struct{}

	// Out receives a line when a kind of report starts failing and when it recovers. Nil discards them.
	Out io.Writer

	// Now is the clock for message times. A nil Now means time.Now.
	Now func() time.Time

	Timing Timing
}

// Sampler reports the bench to Dash until its context ends. Each kind of
// report runs on its own, so a Dash that is slow to answer one never holds up
// another, and never holds up taking a metrics sample.
type Sampler struct {
	host    Host
	meter   Meter
	watcher Watcher
	finder  Finder
	dash    Dash
	backlog *backlog.Buffer
	out     io.Writer
	now     func() time.Time
	timing  Timing

	live         liveConfig
	configPoller *ConfigPoller
	changed      func(dash.ConfigAnswer)
	outages      outages
	wakeSend     chan struct{}
	recheck      chan struct{}
	benchChanged <-chan struct{}
}

// New returns a Sampler holding the config in options, and sizes the backlog to
// an hour of samples at that config's interval.
func New(options Options) *Sampler {
	now := options.Now
	if now == nil {
		now = time.Now
	}

	s := &Sampler{
		host:     options.Host,
		meter:    options.Meter,
		watcher:  options.Watcher,
		finder:   options.Finder,
		dash:     options.Dash,
		backlog:  options.Backlog,
		out:      options.Out,
		now:      now,
		timing:   options.Timing.withDefaults(),
		changed:  options.ConfigChanged,
		wakeSend: make(chan struct{}, 1),
		recheck:  make(chan struct{}, 1),

		benchChanged: options.BenchChanged,
	}
	s.configPoller = &ConfigPoller{
		Dash: options.Dash, ETag: options.ETag, Poll: s.timing.ConfigPoll,
		Changed: s.configChanged, Out: options.Out,
	}
	s.live.set(options.Config)
	s.backlog.Resize(backlog.CapacityFor(s.sampleInterval()))
	return s
}

// Recheck makes the harness versions be read and sent again now, such as after
// an update changed one. It does not wait.
func (s *Sampler) Recheck() {
	select {
	case s.recheck <- struct{}{}:
	default:
	}
}

// Run reports until ctx ends, which is not an error, and returns once every
// report has stopped.
func (s *Sampler) Run(ctx context.Context) error {
	var running sync.WaitGroup
	running.Go(func() { s.runInfo(ctx) })
	running.Go(func() { s.runSampling(ctx) })
	running.Go(func() { s.runDelivery(ctx) })
	running.Go(func() { s.runProcesses(ctx) })
	running.Go(func() { s.runHarnesses(ctx) })
	running.Go(func() { s.runConfig(ctx) })
	running.Wait()
	return nil
}

func (t Timing) withDefaults() Timing {
	t.ConfigPoll = orDefault(t.ConfigPoll, time.Minute)
	t.HarnessRecheck = orDefault(t.HarnessRecheck, time.Hour)
	t.InfoCheck = orDefault(t.InfoCheck, 5*time.Minute)
	t.MinBackoff = orDefault(t.MinBackoff, time.Second)
	t.MaxBackoff = orDefault(t.MaxBackoff, 5*time.Minute)
	return t
}

func orDefault(value, fallback time.Duration) time.Duration {
	if value <= 0 {
		return fallback
	}
	return value
}
