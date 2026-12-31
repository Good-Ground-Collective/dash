package sampling_test

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backlog"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sampling"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

var epoch = time.Date(2026, 11, 30, 10, 0, 0, 0, time.UTC)

const tick = 5 * time.Millisecond

type fakeHost struct {
	mu   sync.Mutex
	info standards.BenchInfoV1Payload
	err  error
}

func (f *fakeHost) Info(context.Context) (standards.BenchInfoV1Payload, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.info, f.err
}

func (f *fakeHost) setPlugins(plugins []standards.BenchInfoV1PayloadPluginsElem) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.info.Plugins = plugins
}

func (f *fakeHost) failWith(err error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.err = err
}

type lockedBuffer struct {
	mu   sync.Mutex
	text strings.Builder
}

func (l *lockedBuffer) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.text.Write(p)
}

func (l *lockedBuffer) count(substring string) int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return strings.Count(l.text.String(), substring)
}

func (f *fakeHost) rename(hostname string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.info.Hostname = hostname
}

type fakeMeter struct {
	mu    sync.Mutex
	taken int
}

func (f *fakeMeter) Measure(context.Context) (standards.BenchMetricsV1Payload, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.taken++
	return standards.BenchMetricsV1Payload{
		SampledAt: epoch.Add(time.Duration(f.taken) * time.Second),
		Disks:     []standards.BenchMetricsV1PayloadDisksElem{},
	}, nil
}

func (f *fakeMeter) count() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.taken
}

type fakeWatcher struct {
	mu    sync.Mutex
	asked [][]string
}

func (f *fakeWatcher) Watch(_ context.Context, names []string) (standards.BenchProcessesV1Payload, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.asked = append(f.asked, names)

	processes := []standards.BenchProcessesV1PayloadProcessesElem{}
	for _, name := range names {
		processes = append(processes, standards.BenchProcessesV1PayloadProcessesElem{Name: name, Running: true, Instances: 1})
	}
	return standards.BenchProcessesV1Payload{Processes: processes}, nil
}

func (f *fakeWatcher) lastAsked() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.asked) == 0 {
		return nil
	}
	return f.asked[len(f.asked)-1]
}

type fakeFinder struct {
	mu      sync.Mutex
	version string
}

func (f *fakeFinder) Find(context.Context) (standards.BenchHarnessesV1Payload, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return standards.BenchHarnessesV1Payload{Harnesses: []standards.BenchHarnessesV1PayloadHarnessesElem{{ID: "claude-code", Version: f.version}}}, nil
}

func (f *fakeFinder) update(version string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.version = version
}

type fakeDash struct {
	mu sync.Mutex

	down       error
	holdMetric chan struct{}
	config     dash.ConfigAnswer
	etagsSeen  []string

	infos     []standards.BenchInfoV1
	metrics   []standards.BenchMetricsV1
	processes []standards.BenchProcessesV1
	harnesses []standards.BenchHarnessesV1
}

func (f *fakeDash) fail(err error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.down = err
}

func (f *fakeDash) ReportInfo(_ context.Context, message standards.BenchInfoV1) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.down != nil {
		return f.down
	}
	f.infos = append(f.infos, message)
	return nil
}

func (f *fakeDash) ReportMetrics(ctx context.Context, message standards.BenchMetricsV1) (dash.MetricsOutcome, error) {
	f.mu.Lock()
	hold := f.holdMetric
	f.mu.Unlock()
	if hold != nil {
		select {
		case <-hold:
		case <-ctx.Done():
			return "", ctx.Err()
		}
	}

	f.mu.Lock()
	defer f.mu.Unlock()
	if f.down != nil {
		return "", f.down
	}
	f.metrics = append(f.metrics, message)
	return dash.MetricsCreated, nil
}

func (f *fakeDash) ReportProcesses(_ context.Context, message standards.BenchProcessesV1) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.down != nil {
		return f.down
	}
	f.processes = append(f.processes, message)
	return nil
}

func (f *fakeDash) ReportHarnesses(_ context.Context, message standards.BenchHarnessesV1) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.down != nil {
		return f.down
	}
	f.harnesses = append(f.harnesses, message)
	return nil
}

func (f *fakeDash) FetchConfig(_ context.Context, etag string) (dash.ConfigAnswer, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.etagsSeen = append(f.etagsSeen, etag)
	if f.down != nil {
		return dash.ConfigAnswer{}, f.down
	}
	if etag != "" && etag == f.config.ETag {
		return dash.ConfigAnswer{ETag: etag, NotModified: true}, nil
	}
	return f.config, nil
}

func (f *fakeDash) sampledAts() []time.Time {
	f.mu.Lock()
	defer f.mu.Unlock()

	taken := make([]time.Time, 0, len(f.metrics))
	for _, message := range f.metrics {
		taken = append(taken, message.Payload.SampledAt)
	}
	return taken
}

func (f *fakeDash) counts() (infos, metrics, processes, harnesses int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.infos), len(f.metrics), len(f.processes), len(f.harnesses)
}

type bench struct {
	host    *fakeHost
	meter   *fakeMeter
	watcher *fakeWatcher
	finder  *fakeFinder
	dash    *fakeDash
	out     *lockedBuffer
	backlog *backlog.Buffer
	sampler *sampling.Sampler
	stop    func()
	changed chan struct{}
}

var errDashDown = errors.New("Dash is unreachable")

func newBench(t *testing.T, timing sampling.Timing, config standards.BenchConfigV1Payload) *bench {
	t.Helper()

	b := &bench{
		host:    &fakeHost{info: standards.BenchInfoV1Payload{Hostname: "studio"}},
		meter:   &fakeMeter{},
		watcher: &fakeWatcher{},
		finder:  &fakeFinder{version: "1.0.0"},
		dash:    &fakeDash{},
		out:     &lockedBuffer{},
		changed: make(chan struct{}, 1),
	}
	var err error
	b.backlog, err = backlog.Open(t.TempDir()+"/backlog.jsonl", 1)
	if err != nil {
		t.Fatalf("backlog.Open() failed: %v", err)
	}

	timing.MinBackoff = max(timing.MinBackoff, time.Millisecond)
	timing.MaxBackoff = max(timing.MaxBackoff, 5*time.Millisecond)
	b.sampler = sampling.New(sampling.Options{
		Host: b.host, Meter: b.meter, Watcher: b.watcher, Finder: b.finder, Dash: b.dash,
		Backlog: b.backlog, Out: b.out, BenchChanged: b.changed, Config: config, ETag: "v1", Timing: timing,
	})
	return b
}

func (b *bench) start(t *testing.T) {
	t.Helper()

	ctx, cancel := context.WithCancel(t.Context())
	ran := make(chan error, 1)
	go func() { ran <- b.sampler.Run(ctx) }()

	stopped := false
	b.stop = func() {
		if stopped {
			return
		}
		stopped = true
		cancel()
		if err := <-ran; err != nil {
			t.Errorf("Run() after stop = %v, want nil", err)
		}
	}
	t.Cleanup(b.stop)
}

func eventually(t *testing.T, what string, condition func() bool) {
	t.Helper()

	deadline := time.Now().Add(10 * time.Second)
	for !condition() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(time.Millisecond)
	}
}
