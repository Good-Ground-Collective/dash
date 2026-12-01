package backlog_test

import (
	"bytes"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backlog"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

var start = time.Date(2026, 11, 30, 10, 0, 0, 0, time.UTC)

func sampleAt(n int) backlog.Sample {
	return backlog.Sample{
		SampledAt:  start.Add(time.Duration(n) * 30 * time.Second),
		CpuPercent: float64(n % 100),
		Disks:      []standards.BenchMetricsV1PayloadDisksElem{{Volume: "/", UsedBytes: n, TotalBytes: 1000}},
		Memory:     standards.BenchMetricsV1PayloadMemory{UsedBytes: n, TotalBytes: 2000},
	}
}

func open(t *testing.T, capacity int) (*backlog.Buffer, string) {
	t.Helper()

	path := filepath.Join(t.TempDir(), "state", "metrics-backlog.jsonl")
	buffer, err := backlog.Open(path, capacity)
	if err != nil {
		t.Fatalf("Open(%s, %d) failed: %v", path, capacity, err)
	}
	return buffer, path
}

func add(t *testing.T, buffer *backlog.Buffer, from, to int) {
	t.Helper()
	for n := from; n <= to; n++ {
		if err := buffer.Add(sampleAt(n)); err != nil {
			t.Fatalf("Add(sample %d) failed: %v", n, err)
		}
	}
}

func drain(t *testing.T, buffer *backlog.Buffer) []backlog.Sample {
	t.Helper()

	var drained []backlog.Sample
	for {
		sample, ok := buffer.Oldest()
		if !ok {
			return drained
		}
		drained = append(drained, sample)
		if err := buffer.Acknowledge(sample.SampledAt); err != nil {
			t.Fatalf("Acknowledge(%v) failed: %v", sample.SampledAt, err)
		}
	}
}

func TestCapacityForHoldsAnHour(t *testing.T) {
	tests := []struct {
		interval time.Duration
		want     int
	}{
		{30 * time.Second, 120},
		{time.Minute, 60},
		{7 * time.Second, 515},
		{2 * time.Hour, 1},
		{0, 1},
	}
	for _, test := range tests {
		if got := backlog.CapacityFor(test.interval); got != test.want {
			t.Errorf("CapacityFor(%v) = %d, want %d", test.interval, got, test.want)
		}
	}
}

func TestBufferHoldsAnHourAndDropsTheOldestPastIt(t *testing.T) {
	capacity := backlog.CapacityFor(30 * time.Second)
	buffer, _ := open(t, capacity)

	add(t, buffer, 1, capacity+5)

	if got := buffer.Len(); got != capacity {
		t.Fatalf("Len() after %d samples = %d, want %d", capacity+5, got, capacity)
	}
	oldest, _ := buffer.Oldest()
	if want := sampleAt(6); !oldest.SampledAt.Equal(want.SampledAt) {
		t.Errorf("Oldest() = sample at %v, want %v: the five oldest should be dropped", oldest.SampledAt, want.SampledAt)
	}
}

func TestBufferDrainsInOrder(t *testing.T) {
	buffer, _ := open(t, 10)
	add(t, buffer, 1, 4)

	got := drain(t, buffer)

	want := []backlog.Sample{sampleAt(1), sampleAt(2), sampleAt(3), sampleAt(4)}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("drained samples differ (-want +got):\n%s", diff)
	}
	if buffer.Len() != 0 {
		t.Errorf("Len() after draining = %d, want 0", buffer.Len())
	}
}

func TestBufferKeepsWhatDashHasNotAnsweredFor(t *testing.T) {
	buffer, _ := open(t, 10)
	add(t, buffer, 1, 4)

	if err := buffer.Acknowledge(sampleAt(2).SampledAt); err != nil {
		t.Fatalf("Acknowledge() failed: %v", err)
	}

	want := []backlog.Sample{sampleAt(3), sampleAt(4)}
	if diff := cmp.Diff(want, drain(t, buffer)); diff != "" {
		t.Errorf("samples left after acknowledging two (-want +got):\n%s", diff)
	}
}

func TestResizeDropsTheOldestWhenTheWindowShrinks(t *testing.T) {
	buffer, _ := open(t, 10)
	add(t, buffer, 1, 10)

	buffer.Resize(3)

	want := []backlog.Sample{sampleAt(8), sampleAt(9), sampleAt(10)}
	if diff := cmp.Diff(want, drain(t, buffer)); diff != "" {
		t.Errorf("samples after Resize(3) (-want +got):\n%s", diff)
	}
}

func TestBufferSurvivesARestart(t *testing.T) {
	buffer, path := open(t, 10)
	add(t, buffer, 1, 6)
	if err := buffer.Acknowledge(sampleAt(2).SampledAt); err != nil {
		t.Fatalf("Acknowledge() failed: %v", err)
	}

	reopened, err := backlog.Open(path, 10)
	if err != nil {
		t.Fatalf("Open() after a restart failed: %v", err)
	}

	want := []backlog.Sample{sampleAt(3), sampleAt(4), sampleAt(5), sampleAt(6)}
	if diff := cmp.Diff(want, drain(t, reopened)); diff != "" {
		t.Errorf("samples after a restart (-want +got):\n%s", diff)
	}
}

func TestBufferAppliesTheCapacityOnReopen(t *testing.T) {
	buffer, path := open(t, 10)
	add(t, buffer, 1, 10)

	reopened, err := backlog.Open(path, 4)
	if err != nil {
		t.Fatalf("Open() failed: %v", err)
	}

	want := []backlog.Sample{sampleAt(7), sampleAt(8), sampleAt(9), sampleAt(10)}
	if diff := cmp.Diff(want, drain(t, reopened)); diff != "" {
		t.Errorf("samples after reopening smaller (-want +got):\n%s", diff)
	}
}

func TestBufferSurvivesATruncatedTrailingLine(t *testing.T) {
	tests := []struct {
		name     string
		trailing string
	}{
		{"half a record", `{"sample":{"sampledAt":"2026-11-30T10:`},
		{"garbage", "\x00\x00\x00"},
		{"a complete record without its line break", `{"sentThrough":"2026-11-30T09:00:00Z"}`},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			buffer, path := open(t, 10)
			add(t, buffer, 1, 3)
			appendToFile(t, path, test.trailing)

			reopened, err := backlog.Open(path, 10)
			if err != nil {
				t.Fatalf("Open() with a damaged last line failed: %v", err)
			}
			if err := reopened.Add(sampleAt(4)); err != nil {
				t.Fatalf("Add() after reopening failed: %v", err)
			}

			again, err := backlog.Open(path, 10)
			if err != nil {
				t.Fatalf("Open() after adding failed: %v", err)
			}
			want := []backlog.Sample{sampleAt(1), sampleAt(2), sampleAt(3), sampleAt(4)}
			if diff := cmp.Diff(want, drain(t, again)); diff != "" {
				t.Errorf("samples after a damaged last line (-want +got):\n%s", diff)
			}
		})
	}
}

func TestBufferFileStaysBounded(t *testing.T) {
	buffer, path := open(t, 5)

	for n := 1; n <= 200; n++ {
		add(t, buffer, n, n)
		if sample, ok := buffer.Oldest(); ok && n%2 == 0 {
			if err := buffer.Acknowledge(sample.SampledAt); err != nil {
				t.Fatalf("Acknowledge() failed: %v", err)
			}
		}
	}

	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if info.Size() > 64*1024 {
		t.Errorf("backlog file is %d bytes after 200 samples at capacity 5, want it compacted", info.Size())
	}
}

func TestReopeningCompactsAFileThatNeverReachedTheRewriteThreshold(t *testing.T) {
	const capacity = 10
	_, path := open(t, capacity)

	next := 1
	for cycle := 1; cycle <= 20; cycle++ {
		buffer, err := backlog.Open(path, capacity)
		if err != nil {
			t.Fatalf("Open() in cycle %d failed: %v", cycle, err)
		}

		raw, err := os.ReadFile(path)
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			t.Fatal(err)
		}
		if lines := bytes.Count(raw, []byte("\n")); lines != buffer.Len() {
			t.Fatalf("backlog file has %d lines after Open() in cycle %d, want the %d samples waiting", lines, cycle, buffer.Len())
		}

		add(t, buffer, next, next+4)
		next += 5
		oldest, _ := buffer.Oldest()
		if err := buffer.Acknowledge(oldest.SampledAt); err != nil {
			t.Fatalf("Acknowledge() failed: %v", err)
		}
	}
}

func TestDefaultPath(t *testing.T) {
	tests := []struct {
		name      string
		stateHome string
		want      string
	}{
		{"absolute state home", "/var/state", "/var/state/bench-daemon/metrics-backlog.jsonl"},
		{"relative state home is ignored", "state", "/home/me/.local/state/bench-daemon/metrics-backlog.jsonl"},
		{"no state home", "", "/home/me/.local/state/bench-daemon/metrics-backlog.jsonl"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			getenv := func(name string) string {
				if name == "XDG_STATE_HOME" {
					return test.stateHome
				}
				return ""
			}
			if got := backlog.DefaultPath(getenv, "/home/me"); got != test.want {
				t.Errorf("DefaultPath(XDG_STATE_HOME=%q) = %q, want %q", test.stateHome, got, test.want)
			}
		})
	}
}

func appendToFile(t *testing.T, path, text string) {
	t.Helper()

	file, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = file.Close() }()
	if _, err := file.WriteString(text); err != nil {
		t.Fatal(err)
	}
}
