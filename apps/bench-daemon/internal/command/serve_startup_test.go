package command_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/configcache"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sampling"
)

const (
	shortBackoff = time.Millisecond
	longBackoff  = 4 * time.Millisecond
)

func startupBench(t *testing.T) servedBench {
	t.Helper()

	s := reportingBench(t, &steadyMeter{})
	s.daemon.ConfigCachePath = filepath.Join(s.dir, "state", "last-config.json")
	s.daemon.Timing = sampling.Timing{
		SampleInterval: 5 * time.Millisecond, ConfigPoll: 20 * time.Millisecond, InfoCheck: time.Minute,
		MinBackoff: shortBackoff, MaxBackoff: longBackoff,
	}
	return s
}

func TestServeStartsWhileDashIsDownAndWaitsForIt(t *testing.T) {
	s := startupBench(t)
	s.server.SetConfigOutage(true)
	s.appendHeartbeats(t, "session-a", 1, 3)
	s.start(t)

	waitFor(t, "several refused config requests", func() bool { return s.server.ConfigRefusals() >= 3 })
	if got := len(s.server.Heartbeats()); got != 0 {
		t.Fatalf("heartbeats stored before Dash answered the config = %d, want 0", got)
	}

	s.server.SetConfigOutage(false)

	s.waitForHeartbeats(t, 3)
	waitFor(t, "metrics", func() bool { return len(s.server.MetricsSampledAt()) >= 1 })
	s.stop()

	output := s.out.String()
	if got := strings.Count(output, "Could not reach Dash and there is no earlier config"); got < 3 {
		t.Errorf("failures logged = %d, want one line per failed attempt, at least 3:\n%s", got, output)
	}
	if !strings.Contains(output, "Connected to") {
		t.Errorf("output has no line for the connection once Dash answered:\n%s", output)
	}
}

func TestServeStartsFromTheLastConfigWhileDashIsDown(t *testing.T) {
	s := startupBench(t)
	s.start(t)
	waitFor(t, "the first run's reports", func() bool { return len(s.server.InfoMessages()) >= 1 })
	s.stop()

	s.server.SetConfigOutage(true)
	s.appendHeartbeats(t, "session-a", 1, 3)
	s.out.Reset()
	s.start(t)

	s.waitForHeartbeats(t, 3)
	waitFor(t, "a config poll to be refused", func() bool { return s.server.ConfigRefusals() >= 2 })
	before := len(s.server.ConfigRequests())
	s.server.SetConfigOutage(false)
	// The poller says it recovered before it asks again, so a second request
	// after the outage means the first one's line has been written.
	waitFor(t, "two config polls to reach Dash after the outage", func() bool { return len(s.server.ConfigRequests()) >= before+2 })
	s.stop()

	output := s.out.String()
	if !strings.Contains(output, "starting from the last config") {
		t.Errorf("output does not say it started from the last config:\n%s", output)
	}
	if !strings.Contains(output, "Starting from the last config for") || !strings.Contains(output, "watching 2 processes") {
		t.Errorf("output does not report the kept config:\n%s", output)
	}
	if !strings.Contains(output, "config requests are reaching Dash again") {
		t.Errorf("output does not say the config was refreshed once Dash answered:\n%s", output)
	}
}

func TestServeEndsWhenDashRejectsTheKey(t *testing.T) {
	s := startupBench(t)
	if err := s.keys.SaveKey(t.Context(), "dash_bench_NOT-THE-KEY"); err != nil {
		t.Fatalf("SaveKey() failed: %v", err)
	}

	err := s.daemon.Serve(context.Background())

	if !errors.Is(err, dash.ErrKeyRejected) {
		t.Errorf("Serve() = %v, want %v", err, dash.ErrKeyRejected)
	}
}

func TestServeRefreshesTheKeptConfigWhenOnlyForwardingHeartbeats(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	s.daemon.ConfigCachePath = filepath.Join(s.dir, "state", "last-config.json")
	s.daemon.Timing = sampling.Timing{ConfigPoll: 20 * time.Millisecond, MinBackoff: shortBackoff, MaxBackoff: longBackoff}

	s.start(t)
	cache := configcache.New(s.daemon.ConfigCachePath)
	settings, err := s.daemon.Settings.Load()
	if err != nil {
		t.Fatalf("Settings.Load() failed: %v", err)
	}
	var fresh dash.ConfigAnswer
	waitFor(t, "the first run to keep its config", func() bool {
		kept, found, _ := cache.Load(settings.APIURL, settings.BenchID)
		fresh = kept
		return found
	})
	s.stop()

	stale := fresh
	stale.ETag = `"stale"`
	if err := cache.Save(settings.APIURL, settings.BenchID, stale); err != nil {
		t.Fatalf("Save() failed: %v", err)
	}

	s.server.SetConfigOutage(true)
	s.appendHeartbeats(t, "session-a", 1, 3)
	s.out.Reset()
	s.start(t)

	s.waitForHeartbeats(t, 3)
	kept, _, _ := cache.Load(settings.APIURL, settings.BenchID)
	if kept.ETag != stale.ETag {
		t.Fatalf("kept config ETag = %q while Dash was down, want the stale %q", kept.ETag, stale.ETag)
	}

	s.server.SetConfigOutage(false)
	waitFor(t, "the kept config to be refreshed", func() bool {
		kept, _, _ := cache.Load(settings.APIURL, settings.BenchID)
		return kept.ETag == fresh.ETag
	})
	s.stop()

	if !strings.Contains(s.out.String(), "Starting from the last config for") {
		t.Errorf("output does not say it started from the last config:\n%s", s.out.String())
	}
}

func TestServeEndsWithoutErrorWhenStoppedDuringTheStartupFetch(t *testing.T) {
	s := startupBench(t)
	asked := make(chan struct{})
	var once sync.Once
	hung := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		once.Do(func() { close(asked) })
		<-r.Context().Done()
	}))
	t.Cleanup(hung.Close)
	paired, err := s.daemon.Settings.Load()
	if err != nil {
		t.Fatalf("Settings.Load() failed: %v", err)
	}
	paired.APIURL = hung.URL
	if err := s.daemon.Settings.Save(paired); err != nil {
		t.Fatalf("Settings.Save() failed: %v", err)
	}

	ctx, cancel := context.WithCancel(t.Context())
	served := make(chan error, 1)
	go func() { served <- s.daemon.Serve(ctx) }()
	<-asked
	cancel()

	select {
	case err := <-served:
		if err != nil {
			t.Errorf("Serve() after stop during the config fetch = %v, want nil", err)
		}
	case <-time.After(20 * time.Second):
		t.Fatal("Serve() did not return after stop during the config fetch")
	}
}

func TestServeEndsWhenDashRefusesTheConfigRequest(t *testing.T) {
	s := serveBench(t, dashtest.Options{ConfigStatus: http.StatusNotFound})
	s.daemon.ConfigCachePath = filepath.Join(s.dir, "state", "last-config.json")
	s.daemon.Timing = sampling.Timing{MinBackoff: shortBackoff, MaxBackoff: longBackoff}

	err := s.daemon.Serve(context.Background())

	var refused *dash.StatusError
	if !errors.As(err, &refused) || refused.Status != http.StatusNotFound {
		t.Fatalf("Serve() = %v, want a 404 status error", err)
	}
}

func TestServeSaysWhenItCannotKeepAChangedConfig(t *testing.T) {
	s := startupBench(t)
	s.start(t)
	waitFor(t, "the first run's reports", func() bool { return len(s.server.InfoMessages()) >= 1 })
	s.stop()

	settings, err := s.daemon.Settings.Load()
	if err != nil {
		t.Fatalf("Settings.Load() failed: %v", err)
	}
	cache := configcache.New(s.daemon.ConfigCachePath)
	kept, found, _ := cache.Load(settings.APIURL, settings.BenchID)
	if !found {
		t.Fatal("the first run kept no config")
	}
	kept.ETag = `"stale"`
	if err := cache.Save(settings.APIURL, settings.BenchID, kept); err != nil {
		t.Fatalf("Save() failed: %v", err)
	}
	state := filepath.Dir(s.daemon.ConfigCachePath)
	if err := os.Chmod(state, 0o500); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(state, 0o700) })
	if err := os.WriteFile(filepath.Join(state, "probe"), nil, 0o600); err == nil {
		t.Skip("the state directory is writable despite its mode")
	}

	s.out.Reset()
	s.server.SetConfigOutage(true)
	s.appendHeartbeats(t, "session-a", 1, 3)
	s.start(t)
	s.waitForHeartbeats(t, 3)
	before := len(s.server.ConfigRequests())
	s.server.SetConfigOutage(false)
	waitFor(t, "two config polls after the outage", func() bool { return len(s.server.ConfigRequests()) >= before+2 })
	s.stop()

	if !strings.Contains(s.out.String(), "Could not keep the config for the next start") {
		t.Errorf("output does not say the changed config could not be kept:\n%s", s.out.String())
	}
}
