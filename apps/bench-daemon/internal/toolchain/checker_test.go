package toolchain_test

import (
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain/toolchaintest"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

func TestCheckerReadFillsTheTasksField(t *testing.T) {
	runner := toolchaintest.Installed(t, goodVersions())
	store := toolchain.NewStore(t.TempDir())
	record, _ := toolchain.Resolve(t.Context(), runner, time.Time{})
	if err := store.Save(record); err != nil {
		t.Fatalf("Save(%+v) failed: %v", record, err)
	}
	checker := toolchain.Checker{Store: store, Runner: runner}

	wantReady := &standards.BenchInfoV1PayloadTasks{
		Ready:        true,
		Chat:         new(true),
		ChatSettings: new(true),
		Agents:       new(true),
		Personal:     new(true),
		Node:         &standards.BenchInfoV1PayloadTasksNode{Path: record.Node.Path, Version: "24.15.0"},
		Claude:       &standards.BenchInfoV1PayloadTasksClaude{Path: record.Claude.Path, Version: "2.1.0"},
		Git:          &standards.BenchInfoV1PayloadTasksGit{Path: record.Git.Path, Version: "2.50.1"},
	}
	if diff := cmp.Diff(wantReady, checker.Read(t.Context())); diff != "" {
		t.Errorf("Read() with every tool present (-want +got):\n%s", diff)
	}

	if err := os.Remove(record.Claude.Path); err != nil {
		t.Fatalf("Remove(%s) failed: %v", record.Claude.Path, err)
	}
	notReady := checker.Read(t.Context())
	if notReady.Ready || notReady.Reason == nil || !strings.Contains(*notReady.Reason, "Claude is missing") {
		t.Errorf("Read() after removing claude = %+v, want not ready naming Claude", notReady)
	}
}

func TestCheckerIsNotReadyWithoutARecord(t *testing.T) {
	got := toolchain.Checker{Store: toolchain.NewStore(t.TempDir())}.Status(t.Context())

	if got.Ready || !strings.Contains(got.Reason, "bench-daemon install") {
		t.Errorf("Status() = ready %v, reason %q, want not ready and a hint to install", got.Ready, got.Reason)
	}
}
