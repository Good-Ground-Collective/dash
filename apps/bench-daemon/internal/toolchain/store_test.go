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
