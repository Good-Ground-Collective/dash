package configcache_test

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/configcache"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

func answer() dash.ConfigAnswer {
	return dash.ConfigAnswer{
		ETag: `"v1"`,
		Config: standards.BenchConfigV1{
			EmittedAt:     time.Date(2026, 11, 30, 9, 0, 0, 0, time.UTC),
			ID:            "6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f",
			Kind:          "bench.config",
			SchemaVersion: "1.0",
			Payload:       standards.BenchConfigV1Payload{WatchList: []string{"claude"}, SamplingIntervalSeconds: 30},
		},
	}
}

func TestLoadReturnsWhatWasSaved(t *testing.T) {
	file := configcache.New(filepath.Join(t.TempDir(), "state", "config.json"))
	if err := file.Save("https://dash.test", "bench-7", answer()); err != nil {
		t.Fatalf("Save() failed: %v", err)
	}

	got, found, err := file.Load("https://dash.test", "bench-7")
	if err != nil || !found {
		t.Fatalf("Load() = found %t, err %v, want the saved config", found, err)
	}
	if got.ETag != `"v1"` || len(got.Config.Payload.WatchList) != 1 || got.Config.Payload.WatchList[0] != "claude" {
		t.Errorf("Load() = %+v, want the saved config and ETag", got)
	}
}

func TestLoadFindsNothingWithoutAFile(t *testing.T) {
	_, found, err := configcache.New(filepath.Join(t.TempDir(), "none.json")).Load("https://dash.test", "bench-7")
	if err != nil || found {
		t.Errorf("Load() = found %t, err %v, want neither", found, err)
	}
}

func TestLoadIgnoresAConfigCachedForAnotherBench(t *testing.T) {
	file := configcache.New(filepath.Join(t.TempDir(), "config.json"))
	if err := file.Save("https://dash.test", "bench-7", answer()); err != nil {
		t.Fatalf("Save() failed: %v", err)
	}

	for _, other := range [][2]string{{"https://dash.test", "bench-8"}, {"https://other.test", "bench-7"}} {
		t.Run(other[0]+" "+other[1], func(t *testing.T) {
			if _, found, _ := file.Load(other[0], other[1]); found {
				t.Errorf("Load(%v) found a config cached for another bench", other)
			}
		})
	}
}

func TestLoadReportsAFileItCannotParse(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	if err := os.WriteFile(path, []byte("{not json"), 0o600); err != nil {
		t.Fatal(err)
	}

	_, found, err := configcache.New(path).Load("https://dash.test", "bench-7")
	if err == nil || found {
		t.Errorf("Load() = found %t, err %v, want an error and no config", found, err)
	}
}

func TestAnEmptyPathKeepsNothing(t *testing.T) {
	file := configcache.New("")
	if err := file.Save("https://dash.test", "bench-7", answer()); err != nil {
		t.Fatalf("Save() failed: %v", err)
	}
	if _, found, _ := file.Load("https://dash.test", "bench-7"); found {
		t.Error("Load() found a config in a cache with no path")
	}
}
