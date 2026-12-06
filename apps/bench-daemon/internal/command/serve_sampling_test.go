package command_test

import (
	"context"
	"encoding/json"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sampling"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

var firstSample = time.Date(2026, 11, 30, 10, 0, 0, 0, time.UTC)

// steadyMeter stamps each sample one second after the one before, so a sample
// the daemon took but did not keep shows up as a gap.
type steadyMeter struct {
	mu    sync.Mutex
	taken int

	// pauseAt, when above zero, makes the call after that many samples wait for
	// its context to end and return the context's error instead of a sample.
	pauseAt int
	paused  chan struct{}
}

func (m *steadyMeter) Measure(ctx context.Context) (standards.BenchMetricsV1Payload, error) {
	m.mu.Lock()
	if m.pauseAt > 0 && m.taken >= m.pauseAt {
		paused := m.paused
		m.pauseAt = 0
		m.mu.Unlock()
		close(paused)
		<-ctx.Done()
		return standards.BenchMetricsV1Payload{}, ctx.Err()
	}
	defer m.mu.Unlock()
	m.taken++
	return standards.BenchMetricsV1Payload{
		SampledAt: firstSample.Add(time.Duration(m.taken) * time.Second),
		Disks:     []standards.BenchMetricsV1PayloadDisksElem{{Volume: "/", UsedBytes: 1, TotalBytes: 2}},
	}, nil
}

func (m *steadyMeter) count() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.taken
}

// pauseAfter makes the meter hold the call after the given number of samples
// until its context ends, and returns a channel closed once that call is made.
// The sampler handles one sample at a time, so by then every earlier sample is
// in the backlog, and stopping the daemon cannot drop one half-handled.
func (m *steadyMeter) pauseAfter(samples int) <-chan struct{} {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.pauseAt = samples
	m.paused = make(chan struct{})
	return m.paused
}

type namedHost struct{}

func (namedHost) Info(context.Context) (standards.BenchInfoV1Payload, error) {
	return standards.BenchInfoV1Payload{
		Hostname: "studio", Os: standards.BenchInfoV1PayloadOs{Name: "linux", Version: "24.04"},
		Architecture: "arm64", Cpu: standards.BenchInfoV1PayloadCpu{Model: "test", Cores: 4},
		MemoryTotalBytes: 1, DaemonVersion: "test",
	}, nil
}

type namedWatcher struct{}

func (namedWatcher) Watch(_ context.Context, names []string) (standards.BenchProcessesV1Payload, error) {
	processes := []standards.BenchProcessesV1PayloadProcessesElem{}
	for _, name := range names {
		processes = append(processes, standards.BenchProcessesV1PayloadProcessesElem{Name: name})
	}
	return standards.BenchProcessesV1Payload{Processes: processes}, nil
}

type onlyClaude struct{}

func (onlyClaude) Find(context.Context) (standards.BenchHarnessesV1Payload, error) {
	return standards.BenchHarnessesV1Payload{Harnesses: []standards.BenchHarnessesV1PayloadHarnessesElem{{ID: "claude-code", Version: "2.0.5"}}}, nil
}

func reportingBench(t *testing.T, meter *steadyMeter) servedBench {
	t.Helper()

	s := serveBench(t, dashtest.Options{})
	s.daemon.Host = namedHost{}
	s.daemon.Meter = meter
	s.daemon.Watcher = namedWatcher{}
	s.daemon.Finder = onlyClaude{}
	s.daemon.BacklogPath = filepath.Join(s.dir, "state", "metrics-backlog.jsonl")
	s.daemon.Timing = sampling.Timing{SampleInterval: 5 * time.Millisecond, ConfigPoll: 20 * time.Millisecond, InfoCheck: time.Minute}
	return s
}

func waitFor(t *testing.T, what string, condition func() bool) {
	t.Helper()

	deadline := time.Now().Add(20 * time.Second)
	for !condition() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(2 * time.Millisecond)
	}
}

func assertNoGap(t *testing.T, stored []time.Time) {
	t.Helper()

	for i, at := range stored {
		if want := firstSample.Add(time.Duration(i+1) * time.Second); !at.Equal(want) {
			t.Fatalf("stored sample %d was taken at %v, want %v: the metrics have a gap or are out of order", i, at, want)
		}
	}
}

func kindOf(t *testing.T, message json.RawMessage) string {
	t.Helper()

	var envelope struct {
		Kind string `json:"kind"`
	}
	if err := json.Unmarshal(message, &envelope); err != nil {
		t.Fatalf("message %s is not JSON: %v", message, err)
	}
	return envelope.Kind
}

func TestServeReportsTheBenchToDash(t *testing.T) {
	s := reportingBench(t, &steadyMeter{})
	s.start(t)

	waitFor(t, "every kind of report", func() bool {
		return len(s.server.InfoMessages()) >= 1 && len(s.server.MetricsSampledAt()) >= 3 &&
			len(s.server.ProcessesMessages()) >= 1 && len(s.server.HarnessesMessages()) >= 1
	})
	s.stop()

	if got := kindOf(t, s.server.InfoMessages()[0]); got != "bench.info" {
		t.Errorf("info message kind = %q, want bench.info", got)
	}
	if got := kindOf(t, s.server.ProcessesMessages()[0]); got != "bench.processes" {
		t.Errorf("processes message kind = %q, want bench.processes", got)
	}
	if got := kindOf(t, s.server.HarnessesMessages()[0]); got != "bench.harnesses" {
		t.Errorf("harnesses message kind = %q, want bench.harnesses", got)
	}
	assertNoGap(t, s.server.MetricsSampledAt())
}

func TestServePollsTheConfigWithItsETag(t *testing.T) {
	s := reportingBench(t, &steadyMeter{})
	s.start(t)

	waitFor(t, "a config poll", func() bool { return len(s.server.ConfigRequests()) >= 3 })
	s.stop()

	requests := s.server.ConfigRequests()
	if requests[0] != "" {
		t.Errorf("startup config request sent If-None-Match %q, want none", requests[0])
	}
	if requests[1] != `"bench-config-1"` {
		t.Errorf("config poll sent If-None-Match %q, want the ETag from the startup answer", requests[1])
	}
}

func TestServeLeavesNoGapInMetricsAfterAnOutage(t *testing.T) {
	meter := &steadyMeter{}
	s := reportingBench(t, meter)
	s.server.SetReportsOutage(true)
	s.start(t)

	waitFor(t, "samples taken while Dash is unreachable", func() bool { return meter.count() >= 30 })
	if got := len(s.server.MetricsSampledAt()); got != 0 {
		t.Fatalf("samples stored during the outage = %d, want 0", got)
	}

	s.server.SetReportsOutage(false)

	waitFor(t, "the outage's samples to arrive", func() bool { return len(s.server.MetricsSampledAt()) >= 30 })
	s.stop()
	assertNoGap(t, s.server.MetricsSampledAt())
}

func TestServeKeepsTheBacklogAcrossARestart(t *testing.T) {
	meter := &steadyMeter{}
	paused := meter.pauseAfter(20)
	s := reportingBench(t, meter)
	s.server.SetReportsOutage(true)
	s.start(t)
	select {
	case <-paused:
	case <-time.After(20 * time.Second):
		t.Fatal("timed out waiting for samples taken while Dash is unreachable")
	}
	s.stop()
	if got := len(s.server.MetricsSampledAt()); got != 0 {
		t.Fatalf("samples stored during the outage = %d, want 0", got)
	}

	s.server.SetReportsOutage(false)
	s.start(t)

	waitFor(t, "the earlier samples to arrive after the restart", func() bool { return len(s.server.MetricsSampledAt()) >= 20 })
	s.stop()
	assertNoGap(t, s.server.MetricsSampledAt())
}

func TestServeForwardsHeartbeatsWhileMetricsAreStuck(t *testing.T) {
	s := reportingBench(t, &steadyMeter{})
	release := s.server.StallMetrics()
	t.Cleanup(release)
	s.appendHeartbeats(t, "session-a", 1, 3)
	s.start(t)

	s.waitForHeartbeats(t, 3)
}

func TestServeReportsMetricsWhileHeartbeatsAreRefused(t *testing.T) {
	s := reportingBench(t, &steadyMeter{})
	s.server.SetOutage(true)
	s.appendHeartbeats(t, "session-a", 1, 3)
	s.start(t)

	waitFor(t, "metrics to arrive while the heartbeat route is down", func() bool { return len(s.server.MetricsSampledAt()) >= 5 })
	if got := len(s.server.Heartbeats()); got != 0 {
		t.Errorf("heartbeats stored while their route was down = %d, want 0", got)
	}
}
