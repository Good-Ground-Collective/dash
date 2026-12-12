package command_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harnessupdate"
)

func daemonUpdateBench(t *testing.T, self string, env map[string]string) (bench, string, *dashtest.Server) {
	t.Helper()

	b, binary := newUpdatingBench(t, self)
	server := newServer(t, dashtest.Options{HarnessUpdates: true})
	b.daemon.Getenv = environment(env)
	storeOptOut(t, b)
	runner := harness.ExecRunner{}
	b.daemon.HarnessUpdater = &harnessupdate.Updater{Runner: runner, Finder: harness.Finder{Runner: runner}, Poll: 5 * time.Millisecond}
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	return b, binary, server
}

func firstResult(t *testing.T, server *dashtest.Server) commandResult {
	t.Helper()

	var result commandResult
	results := server.CommandResults()
	if len(results) == 0 {
		t.Fatalf("no command result reported, want one")
	}
	if err := json.Unmarshal(results[0], &result); err != nil {
		t.Fatalf("result is not JSON: %v", err)
	}
	return result
}

func TestRunAsAServiceUpdatesTheDaemonWhenAskedEvenWithAutoUpdateOffThenExits(t *testing.T) {
	b, binary, server := daemonUpdateBench(t, "0.1.0", map[string]string{"BENCH_DAEMON_SERVICE": "1"})
	id := server.QueueUpdate("bench-daemon")
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()

	if err := b.daemon.Execute(ctx, []string{"run"}); err != nil {
		t.Fatalf("run failed: %v", err)
	}

	if ctx.Err() != nil {
		t.Fatal("run kept going until the test timed out, want it to exit after the update")
	}
	if got := readBinary(t, binary); got != latestBinary {
		t.Errorf("binary = %q, want %q", got, latestBinary)
	}
	got := firstResult(t, server).Payload
	if got.CommandID != id || got.Outcome != "updated" || got.VersionAfter != "0.2.0" {
		t.Errorf("result = %+v, want command %s updated to 0.2.0 reported before the exit", got, id)
	}
}

func TestRunByHandRefusesToUpdateTheDaemonAndChangesNothing(t *testing.T) {
	b, binary, server := daemonUpdateBench(t, "0.1.0", map[string]string{})
	server.QueueUpdate("bench-daemon")
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- b.daemon.Execute(ctx, []string{"run"}) }()

	waitFor(t, "the refusal", func() bool { return len(server.CommandResults()) > 0 })
	cancel()
	if err := <-done; err != nil {
		t.Fatalf("run failed: %v", err)
	}

	if got := firstResult(t, server).Payload; got.Outcome != "failed" {
		t.Errorf("result = %+v, want failed", got)
	}
	if got := readBinary(t, binary); got != currentBinary {
		t.Errorf("binary = %q, want it untouched", got)
	}
}
