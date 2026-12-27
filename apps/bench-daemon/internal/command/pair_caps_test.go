package command_test

import (
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/settings"
)

func TestPairKeepsTheCapsOnTaskContainers(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	cpus, memory, pids := 2.5, int64(1<<30), int64(128)
	caps := settings.SandboxCaps{SandboxCPUs: &cpus, SandboxMemoryBytes: &memory, SandboxPIDs: &pids}
	if err := b.daemon.Settings.Save(settings.Settings{APIURL: server.URL, BenchID: "bench-7", SandboxCaps: caps}); err != nil {
		t.Fatalf("Save() failed: %v", err)
	}

	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}

	if diff := cmp.Diff(caps, savedSettings(t, b).SandboxCaps); diff != "" {
		t.Errorf("saved caps (-want +got):\n%s", diff)
	}
}
