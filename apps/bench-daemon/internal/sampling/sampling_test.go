package sampling_test

import (
	"errors"
	"net/http"
	"slices"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sampling"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

var watching = standards.BenchConfigV1Payload{WatchList: []string{"claude", "codex"}, SamplingIntervalSeconds: 30}

func fast() sampling.Timing {
	return sampling.Timing{SampleInterval: tick, ConfigPoll: tick, InfoCheck: tick, HarnessRecheck: time.Hour}
}

func TestSamplerDescribesTheBenchAtStartAndWhenItChanges(t *testing.T) {
	b := newBench(t, fast(), watching)
	b.start(t)

	eventually(t, "the first description", func() bool { infos, _, _, _ := b.dash.counts(); return infos == 1 })
	time.Sleep(10 * tick)
	if infos, _, _, _ := b.dash.counts(); infos != 1 {
		t.Fatalf("descriptions sent while nothing changed = %d, want 1", infos)
	}

	b.host.rename("studio-2")

	eventually(t, "the changed description", func() bool { infos, _, _, _ := b.dash.counts(); return infos == 2 })
	b.stop()
	if got := b.dash.infos[1].Payload.Hostname; got != "studio-2" {
		t.Errorf("second description's hostname = %q, want studio-2", got)
	}
	if first := b.dash.infos[0]; first.Kind != "bench.info" || first.SchemaVersion != standards.BenchInfoV1Version || first.ID == "" || first.ID == b.dash.infos[1].ID {
		t.Errorf("descriptions' envelopes = %+v and %+v, want kind bench.info, version %s and distinct ids", first, b.dash.infos[1], standards.BenchInfoV1Version)
	}
}

func TestSamplerDescribesTheBenchAgainWhenAPluginVersionChanges(t *testing.T) {
	b := newBench(t, fast(), watching)
	b.start(t)
	eventually(t, "the first description", func() bool { infos, _, _, _ := b.dash.counts(); return infos == 1 })

	b.host.setPlugins([]standards.BenchInfoV1PayloadPluginsElem{{ID: "flight-rules@flight-rules", Version: "3.40.0"}})

	eventually(t, "the changed description", func() bool { infos, _, _, _ := b.dash.counts(); return infos == 2 })
	b.stop()
	want := []standards.BenchInfoV1PayloadPluginsElem{{ID: "flight-rules@flight-rules", Version: "3.40.0"}}
	if diff := cmp.Diff(want, b.dash.infos[1].Payload.Plugins); diff != "" {
		t.Errorf("second description's plugins (-want +got):\n%s", diff)
	}
}

func TestSamplerSendsMetricsOldestFirstEverySample(t *testing.T) {
	b := newBench(t, fast(), watching)
	b.start(t)

	eventually(t, "five metrics messages", func() bool { _, metrics, _, _ := b.dash.counts(); return metrics >= 5 })
	b.stop()

	taken := b.dash.sampledAts()
	for i, at := range taken {
		if want := epoch.Add(time.Duration(i+1) * time.Second); !at.Equal(want) {
			t.Fatalf("metrics message %d has sampledAt %v, want %v: samples go out once each, in order", i, at, want)
		}
	}
	if kind := b.dash.metrics[0].Kind; kind != "bench.metrics" {
		t.Errorf("metrics envelope kind = %q, want bench.metrics", kind)
	}
}

func TestSamplerReportsTheWatchListFromDash(t *testing.T) {
	b := newBench(t, fast(), watching)
	b.start(t)

	eventually(t, "a process report", func() bool { _, _, processes, _ := b.dash.counts(); return processes >= 1 })
	b.stop()

	if diff := cmp.Diff([]string{"claude", "codex"}, b.watcher.lastAsked()); diff != "" {
		t.Errorf("watch list asked for (-want +got):\n%s", diff)
	}
	var names []string
	for _, process := range b.dash.processes[0].Payload.Processes {
		names = append(names, process.Name)
	}
	if diff := cmp.Diff([]string{"claude", "codex"}, names); diff != "" {
		t.Errorf("processes reported (-want +got):\n%s", diff)
	}
}

func TestSamplerFollowsAChangedConfigAndSkipsAnUnchangedOne(t *testing.T) {
	b := newBench(t, fast(), watching)
	b.dash.config = dash.ConfigAnswer{ETag: "v2", Config: standards.BenchConfigV1{Payload: standards.BenchConfigV1Payload{WatchList: []string{"node"}, SamplingIntervalSeconds: 30}}}
	b.start(t)

	eventually(t, "the new watch list", func() bool { return slices.Equal(b.watcher.lastAsked(), []string{"node"}) })
	eventually(t, "a poll answered not modified", func() bool {
		b.dash.mu.Lock()
		defer b.dash.mu.Unlock()
		return slices.Contains(b.dash.etagsSeen, "v2")
	})
	b.stop()

	if first := b.dash.etagsSeen[0]; first != "v1" {
		t.Errorf("first config poll sent ETag %q, want the one the daemon started with, v1", first)
	}
}

func TestSamplerReportsHarnessesAtStartOnRecheckAndOnSchedule(t *testing.T) {
	timing := fast()
	timing.HarnessRecheck = 100 * time.Millisecond
	b := newBench(t, timing, watching)
	b.start(t)
	eventually(t, "the first harness report", func() bool { _, _, _, harnesses := b.dash.counts(); return harnesses == 1 })

	b.finder.update("1.1.0")
	b.sampler.Recheck()

	eventually(t, "the report after Recheck", func() bool { _, _, _, harnesses := b.dash.counts(); return harnesses >= 2 })
	b.dash.mu.Lock()
	second := b.dash.harnesses[1].Payload.Harnesses[0].Version
	b.dash.mu.Unlock()
	if second != "1.1.0" {
		t.Errorf("harness version after Recheck = %q, want 1.1.0", second)
	}

	eventually(t, "a scheduled report", func() bool { _, _, _, harnesses := b.dash.counts(); return harnesses >= 3 })
}

func TestSamplerLeavesNoGapInMetricsAfterAnOutage(t *testing.T) {
	b := newBench(t, fast(), watching)
	b.dash.fail(errDashDown)
	b.start(t)

	eventually(t, "twenty samples kept while Dash is down", func() bool { return b.backlog.Len() >= 20 })
	if _, metrics, _, _ := b.dash.counts(); metrics != 0 {
		t.Fatalf("metrics delivered while Dash was down = %d, want 0", metrics)
	}

	b.dash.fail(nil)

	eventually(t, "the backlog to drain", func() bool {
		_, metrics, _, _ := b.dash.counts()
		return metrics >= 25 && b.backlog.Len() < 5
	})
	b.stop()

	taken := b.dash.sampledAts()
	for i, at := range taken {
		if want := epoch.Add(time.Duration(i+1) * time.Second); !at.Equal(want) {
			t.Fatalf("metrics message %d has sampledAt %v, want %v: the outage left a gap or reordered samples", i, at, want)
		}
	}
	if emitted, sampled := b.dash.metrics[0].EmittedAt, b.dash.metrics[0].Payload.SampledAt; !emitted.After(sampled) {
		t.Errorf("backfilled sample emittedAt = %v, sampledAt = %v, want it emitted after it was sampled", emitted, sampled)
	}
}

func TestSamplerKeepsSamplingWhileDashIsSlowToTakeMetrics(t *testing.T) {
	b := newBench(t, fast(), watching)
	b.dash.holdMetric = make(chan struct{})
	b.start(t)
	t.Cleanup(func() { b.stop() })

	eventually(t, "samples to pile up behind a stuck request", func() bool { return b.backlog.Len() >= 10 })

	if _, _, processes, harnesses := b.dash.counts(); processes == 0 || harnesses == 0 {
		t.Errorf("processes = %d, harnesses = %d while metrics were stuck, want other reports to carry on", processes, harnesses)
	}
}

func TestSamplerGivesUpOnASampleDashRefusesAsInvalid(t *testing.T) {
	b := newBench(t, fast(), watching)
	b.dash.fail(&dash.StatusError{Path: "/api/benches/bench-7/metrics", Status: http.StatusBadRequest})
	b.start(t)

	eventually(t, "the backlog to be emptied of refused samples", func() bool { return b.meter.count() >= 5 && b.backlog.Len() < 3 })
}

func TestSamplerSaysEachFailureAgainAfterARecovery(t *testing.T) {
	b := newBench(t, fast(), watching)
	b.start(t)
	eventually(t, "the first description", func() bool { infos, _, _, _ := b.dash.counts(); return infos == 1 })

	for round := 1; round <= 2; round++ {
		b.host.failWith(errors.New("cannot read the host"))
		eventually(t, "the failure to be said", func() bool { return b.out.count("could not send bench descriptions") == round })

		b.host.failWith(nil)
		eventually(t, "the recovery to be said", func() bool { return b.out.count("bench descriptions are reaching Dash again") == round })
	}
}

func TestSamplerSaysOneLineForARunOfRefusedMetrics(t *testing.T) {
	b := newBench(t, fast(), watching)
	b.dash.fail(&dash.StatusError{Path: "/api/benches/bench-7/metrics", Status: http.StatusBadRequest})
	b.start(t)

	eventually(t, "several refused samples", func() bool { return b.meter.count() >= 8 && b.backlog.Len() < 3 })
	b.stop()

	if got := b.out.count("Dash refused metrics"); got != 1 {
		t.Errorf("refusal lines for consecutive refused metrics = %d, want 1", got)
	}
}

func TestSamplerSaysARefusalAgainAfterAnAcceptedMessage(t *testing.T) {
	b := newBench(t, fast(), watching)
	b.dash.fail(&dash.StatusError{Path: "/api/benches/bench-7/metrics", Status: http.StatusBadRequest})
	b.start(t)
	eventually(t, "the first refusal", func() bool { return b.out.count("Dash refused metrics") == 1 })

	b.dash.fail(nil)
	eventually(t, "a metrics message accepted", func() bool { _, metrics, _, _ := b.dash.counts(); return metrics >= 1 })
	b.dash.fail(&dash.StatusError{Path: "/api/benches/bench-7/metrics", Status: http.StatusBadRequest})

	eventually(t, "the second refusal", func() bool { return b.out.count("Dash refused metrics") == 2 })
}

func TestSamplerRetriesAfterDashErrors(t *testing.T) {
	b := newBench(t, fast(), watching)
	b.dash.fail(&dash.StatusError{Path: "/api/benches/bench-7/info", Status: http.StatusServiceUnavailable})
	b.start(t)
	time.Sleep(10 * tick)
	if infos, _, _, _ := b.dash.counts(); infos != 0 {
		t.Fatalf("descriptions stored while Dash answered 503 = %d, want 0", infos)
	}

	b.dash.fail(nil)

	eventually(t, "the description to be sent after Dash recovers", func() bool { infos, _, _, _ := b.dash.counts(); return infos == 1 })
}

func TestSamplerDescribesTheBenchAgainWhenToldItChanged(t *testing.T) {
	timing := fast()
	timing.InfoCheck = time.Hour
	b := newBench(t, timing, watching)
	b.start(t)
	eventually(t, "the first description", func() bool { infos, _, _, _ := b.dash.counts(); return infos == 1 })

	b.host.rename("studio-2")
	b.changed <- struct{}{}

	eventually(t, "the changed description", func() bool { infos, _, _, _ := b.dash.counts(); return infos == 2 })
}
