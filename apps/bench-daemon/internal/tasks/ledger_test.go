package tasks_test

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

func TestLedgerKeepsEntriesAcrossInstances(t *testing.T) {
	path := filepath.Join(t.TempDir(), "tasks", "ledger.json")
	first := tasks.LedgerEntry{TaskID: "task-1", Dir: "/state/tasks/task-1", Clone: "/work/repo"}
	second := tasks.LedgerEntry{TaskID: "task-2", Dir: "/state/tasks/task-2"}
	if err := (&tasks.Ledger{Path: path}).Add(first); err != nil {
		t.Fatalf("Add(%v) failed: %v", first, err)
	}
	if err := (&tasks.Ledger{Path: path}).Add(second); err != nil {
		t.Fatalf("Add(%v) failed: %v", second, err)
	}

	got, err := (&tasks.Ledger{Path: path}).Entries()
	if err != nil {
		t.Fatalf("Entries() failed: %v", err)
	}

	if diff := cmp.Diff([]tasks.LedgerEntry{first, second}, got); diff != "" {
		t.Errorf("Entries() (-want +got):\n%s", diff)
	}
}

func TestLedgerRemoveDropsOneEntryAndToleratesAnUnknownTask(t *testing.T) {
	ledger := &tasks.Ledger{Path: filepath.Join(t.TempDir(), "ledger.json")}
	for _, id := range []string{"task-1", "task-2"} {
		if err := ledger.Add(tasks.LedgerEntry{TaskID: id, Dir: "/state/" + id}); err != nil {
			t.Fatalf("Add(%s) failed: %v", id, err)
		}
	}

	for _, id := range []string{"task-1", "task-3"} {
		if err := ledger.Remove(id); err != nil {
			t.Fatalf("Remove(%s) failed: %v", id, err)
		}
	}

	got, err := ledger.Entries()
	if err != nil {
		t.Fatalf("Entries() failed: %v", err)
	}
	if diff := cmp.Diff([]tasks.LedgerEntry{{TaskID: "task-2", Dir: "/state/task-2"}}, got); diff != "" {
		t.Errorf("Entries() (-want +got):\n%s", diff)
	}
}

func TestLedgerAddReplacesTheEntryForTheSameTask(t *testing.T) {
	ledger := &tasks.Ledger{Path: filepath.Join(t.TempDir(), "ledger.json")}
	for _, dir := range []string{"/state/old", "/state/new"} {
		if err := ledger.Add(tasks.LedgerEntry{TaskID: "task-1", Dir: dir}); err != nil {
			t.Fatalf("Add(%s) failed: %v", dir, err)
		}
	}

	got, err := ledger.Entries()
	if err != nil {
		t.Fatalf("Entries() failed: %v", err)
	}
	if diff := cmp.Diff([]tasks.LedgerEntry{{TaskID: "task-1", Dir: "/state/new"}}, got); diff != "" {
		t.Errorf("Entries() (-want +got):\n%s", diff)
	}
}

func TestLedgerWithoutAFileHoldsNothingAndAnUnreadableOneIsAnError(t *testing.T) {
	path := filepath.Join(t.TempDir(), "ledger.json")
	ledger := &tasks.Ledger{Path: path}

	got, err := ledger.Entries()
	if err != nil || len(got) != 0 {
		t.Errorf("Entries() without a file = %v, %v, want none and no error", got, err)
	}

	if err := os.WriteFile(path, []byte("{not json"), 0o600); err != nil {
		t.Fatalf("WriteFile(%s) failed: %v", path, err)
	}
	if _, err := ledger.Entries(); err == nil {
		t.Error("Entries() of a damaged file = nil error, want one")
	}
	if err := ledger.Add(tasks.LedgerEntry{TaskID: "task-1", Dir: "/state/task-1"}); err == nil {
		t.Error("Add() to a damaged file = nil error, want one")
	}
}

func TestLedgerSetRunnerRecordsTheRunnerOfOneTaskAndToleratesAnUnknownTask(t *testing.T) {
	ledger := &tasks.Ledger{Path: filepath.Join(t.TempDir(), "ledger.json")}
	for _, id := range []string{"task-1", "task-2"} {
		if err := ledger.Add(tasks.LedgerEntry{TaskID: id, Dir: "/state/" + id}); err != nil {
			t.Fatalf("Add(%s) failed: %v", id, err)
		}
	}
	runner := tasks.RunnerProcess{PID: 42, Group: 42, Started: "1000.5"}

	for _, id := range []string{"task-2", "task-3"} {
		if err := ledger.SetRunner(id, runner); err != nil {
			t.Fatalf("SetRunner(%s) failed: %v", id, err)
		}
	}

	got, err := ledger.Entries()
	if err != nil {
		t.Fatalf("Entries() failed: %v", err)
	}
	want := []tasks.LedgerEntry{
		{TaskID: "task-1", Dir: "/state/task-1"},
		{TaskID: "task-2", Dir: "/state/task-2", Runner: &runner},
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("Entries() (-want +got):\n%s", diff)
	}
}

func TestLedgerSetSessionKeepsWhatTheCallLeavesOutTakesTheLatestCostAndDropsTheRunnerOnceResumable(t *testing.T) {
	ledger := &tasks.Ledger{Path: filepath.Join(t.TempDir(), "ledger.json")}
	runner := tasks.RunnerProcess{PID: 4, Group: 4, Started: "x"}
	entry := tasks.LedgerEntry{TaskID: "task-1", Dir: "/state/task-1", Kind: "chat", ClaimID: "claim-1", Runner: &runner}
	if err := ledger.Add(entry); err != nil {
		t.Fatalf("Add(%+v) failed: %v", entry, err)
	}

	for _, session := range []tasks.Session{
		{SessionID: "session-1", State: "running"},
		{State: "resumable", CostUSD: 0.25, Turns: 2},
		{CostUSD: 0.75, Turns: 5},
		{CostUSD: 0.5, Turns: 4},
		{Seq: 4},
		{},
	} {
		if err := ledger.SetSession("task-1", session); err != nil {
			t.Fatalf("SetSession(%+v) failed: %v", session, err)
		}
	}
	got, err := (&tasks.Ledger{Path: ledger.Path}).Entries()
	if err != nil {
		t.Fatalf("Entries() failed: %v", err)
	}

	want := []tasks.LedgerEntry{{TaskID: "task-1", Dir: "/state/task-1", Kind: "chat", ClaimID: "claim-1", SessionID: "session-1", State: "resumable", CostUSD: 0.5, Turns: 5, Seq: 4}}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("Entries() (-want +got):\n%s", diff)
	}
	if err := ledger.SetSession("task-unknown", tasks.Session{State: "running"}); err != nil {
		t.Errorf("SetSession(task-unknown) = %v, want no error", err)
	}
}
