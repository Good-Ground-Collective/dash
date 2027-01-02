package tasks_test

import (
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

func TestSupervisorReportsHeldTasksAndClearsTheLedgerBeforeItClaimsAnything(t *testing.T) {
	b, _, root := scratchBench(t, "done")
	held := b.server.QueueTask("Held when the daemon died.")
	if _, err := b.link.Link.ClaimTask(t.Context(), held); err != nil {
		t.Fatalf("ClaimTask(%s) failed: %v", held, err)
	}
	left := filepath.Join(root, "task-left")
	if err := os.MkdirAll(left, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := (&tasks.Ledger{Path: filepath.Join(root, "ledger.json")}).Add(tasks.LedgerEntry{TaskID: "task-left", Dir: left}); err != nil {
		t.Fatal(err)
	}
	fresh := b.server.QueueTask("Asked after the restart.")
	firstReport := make(chan []string, 1)
	b.link.beforeResult = func() {
		select {
		case firstReport <- b.link.claimed():
		default:
		}
	}
	b.start()

	waitFor(t, "both results", func() bool { return len(b.server.TaskResults()) == 2 })
	claimedBeforeReport := <-firstReport

	results := b.results()
	got := results[0].Payload
	if got.TaskID != held || got.Outcome != standards.TaskResultV1PayloadOutcomeFailed || got.Failure == nil || got.Failure.Code != "daemon_restarted" {
		t.Errorf("first result = %q %q %+v, want task %s failed daemon_restarted", got.TaskID, got.Outcome, got.Failure, held)
	}
	if got.ClaimID != "claim-"+held {
		t.Errorf("first result claim = %q, want claim-%s", got.ClaimID, held)
	}
	if len(claimedBeforeReport) != 0 {
		t.Errorf("claimed %v before the held task was reported, want nothing", claimedBeforeReport)
	}
	if second := results[1].Payload; second.TaskID != fresh || second.Outcome != standards.TaskResultV1PayloadOutcomeDone {
		t.Errorf("second result = %q %q, want task %s done", second.TaskID, second.Outcome, fresh)
	}
	if _, err := os.Stat(left); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("Stat(%s) = %v, want the folder left by the last run removed", left, err)
	}
}

func TestSupervisorRemovesLeftoverFlightRulesConfigsWhenItStarts(t *testing.T) {
	b, stateDir := newMissionBench(t, "done")
	configs := filepath.Join(stateDir, "mission-config")
	leftover := filepath.Join(configs, "task-1-leftover")
	if err := os.MkdirAll(leftover, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(leftover, "flight-rules.local.md"), []byte("leftover"), 0o600); err != nil {
		t.Fatal(err)
	}
	b.server.QueueTask("Asked after the restart.")

	b.start()
	b.waitForResult()

	if _, err := os.Stat(configs); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("Stat(%s) = %v, want the flight-rules configs left by the last run removed", configs, err)
	}
}
