package toolchain_test

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

func TestStoreKeepsTheRecordInTheDaemonsConfigFolder(t *testing.T) {
	configDir := t.TempDir()
	store := toolchain.NewStore(configDir)
	record := toolchain.Record{Tasks: true, Node: toolchain.Tool{Path: "/n/node", Version: "24.0.0"}, CheckedAt: time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)}

	if err := store.Save(record); err != nil {
		t.Fatalf("Save() failed: %v", err)
	}
	got, err := store.Load()

	if err != nil {
		t.Fatalf("Load() failed: %v", err)
	}
	if diff := cmp.Diff(record, got); diff != "" {
		t.Errorf("Load() (-want +got):\n%s", diff)
	}
	if _, err := os.Stat(filepath.Join(configDir, "bench-daemon", "toolchain.json")); err != nil {
		t.Errorf("toolchain.json is not in the bench-daemon config folder: %v", err)
	}
}

func TestStoreWritesOnlyTasksFalseForANoTasksBench(t *testing.T) {
	store := toolchain.NewStore(t.TempDir())

	if err := store.Save(toolchain.Record{}); err != nil {
		t.Fatalf("Save() failed: %v", err)
	}
	content, err := os.ReadFile(store.Path)
	if err != nil {
		t.Fatal(err)
	}

	if got := strings.Join(strings.Fields(string(content)), ""); got != `{"tasks":false}` {
		t.Errorf("toolchain.json = %s, want {\"tasks\": false}", content)
	}
}

func TestStoreLoadAnswersNotRecordedWhenThereIsNoFile(t *testing.T) {
	_, err := toolchain.NewStore(t.TempDir()).Load()

	if !errors.Is(err, toolchain.ErrNotRecorded) {
		t.Errorf("Load() error = %v, want %v", err, toolchain.ErrNotRecorded)
	}
}

func TestCheckerReadFillsTheTasksField(t *testing.T) {
	runner := installedTools(t, goodVersions())
	store := toolchain.NewStore(t.TempDir())
	record, _ := toolchain.Resolve(t.Context(), runner, time.Time{})
	if err := store.Save(record); err != nil {
		t.Fatal(err)
	}
	checker := toolchain.Checker{Store: store, Runner: runner}

	ready := checker.Read(t.Context())
	if !ready.Ready || ready.Reason != nil || ready.Node == nil || ready.Node.Path != record.Node.Path || ready.Claude.Version != "2.1.0" || ready.Git.Version != "2.50.1" {
		t.Errorf("Read() = %+v, want ready with the three tools", ready)
	}

	if err := os.Remove(record.Claude.Path); err != nil {
		t.Fatal(err)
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
