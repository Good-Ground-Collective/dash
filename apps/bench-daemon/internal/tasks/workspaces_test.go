package tasks_test

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// scratchBench is a bench whose tasks work in GitWorkspaces folders. With no
// repository on a task they are scratch folders, which need no git.
func scratchBench(t *testing.T, behaviour string) (*bench, *tasks.GitWorkspaces, string) {
	t.Helper()

	b := newBench(t, behaviour)
	root := filepath.Join(t.TempDir(), "tasks")
	workspaces := tasks.NewGitWorkspaces(root, filepath.Join(t.TempDir(), "records"), nil)
	b.supervisor.Workspaces = workspaces
	return b, workspaces, root
}

func waitForEmptyLedger(t *testing.T, root string) {
	t.Helper()

	waitFor(t, "the ledger to empty", func() bool {
		entries, err := (&tasks.Ledger{Path: filepath.Join(root, "ledger.json")}).Entries()
		return err == nil && len(entries) == 0
	})
}

func TestSupervisorRemovesTheTaskFolderOnEveryEnding(t *testing.T) {
	cases := []struct {
		name      string
		behaviour string
		prepare   func(b *bench)
		end       func(b *bench, taskID string)
		reports   bool
	}{
		{name: "done", behaviour: "done", reports: true},
		{name: "failed", behaviour: "failed", reports: true},
		{
			name:      "cancelled",
			behaviour: "wait-for-cancel",
			end:       func(b *bench, taskID string) { b.server.RequestTaskCancel(taskID) },
			reports:   true,
		},
		{
			name:      "lease lost",
			behaviour: "wait-for-cancel",
			end:       func(b *bench, taskID string) { b.server.ExpireTaskLease(taskID) },
		},
		{
			name:      "time limit",
			behaviour: "wait-for-cancel",
			prepare: func(b *bench) {
				b.supervisor.TimeLimit = 20 * time.Millisecond
				b.supervisor.LimitGrace = 10 * time.Millisecond
			},
			reports: true,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b, _, root := scratchBench(t, tc.behaviour)
			if tc.prepare != nil {
				tc.prepare(b)
			}
			taskID := b.server.QueueTask("Where does the folder go?")
			b.start()
			if tc.end != nil {
				b.file("start-" + taskID + ".json")
				tc.end(b, taskID)
			}

			if tc.reports {
				b.waitForResult()
			}

			waitForEmptyLedger(t, root)
			if _, err := os.Stat(filepath.Join(root, taskID)); !errors.Is(err, os.ErrNotExist) {
				t.Errorf("Stat(task folder) = %v, want it gone after the task ended %s", err, tc.name)
			}
		})
	}
}

func TestSupervisorRunsTheRunnerInTheTaskFolder(t *testing.T) {
	b, _, root := scratchBench(t, "done")
	taskID := b.server.QueueTask("Where am I?")
	b.start()
	b.waitForResult()

	var env struct{ Cwd string }
	if err := json.Unmarshal([]byte(b.file("env-"+taskID+".json")), &env); err != nil {
		t.Fatalf("decode the environment: %v", err)
	}
	if got, want := realPath(t, filepath.Dir(env.Cwd)), realPath(t, root); got != want {
		t.Errorf("runner folder is in %q, want it in %q", got, want)
	}
	if got, want := filepath.Base(env.Cwd), taskID; got != want {
		t.Errorf("runner folder is named %q, want %q", got, want)
	}
}

func TestSupervisorReportsNoCloneForALinkedTaskWithoutOne(t *testing.T) {
	b, _, root := scratchBench(t, "done")
	repository := "owner/repo"
	b.link.repository = &repository
	b.supervisor.Workspaces = tasks.NewGitWorkspaces(root, filepath.Join(t.TempDir(), "records"), nil)
	b.server.QueueTask("What does this repository do?")
	b.start()

	got := b.waitForResult().Payload

	if got.Outcome != standards.TaskResultV1PayloadOutcomeFailed || got.Failure == nil {
		t.Fatalf("result = %q %+v, want failed with a failure", got.Outcome, got.Failure)
	}
	if want := "No clone of owner/repo on this bench"; got.Failure.Code != "no_clone" || got.Failure.Message != want {
		t.Errorf("failure = %+v, want no_clone saying %q", got.Failure, want)
	}
	if started := b.runner.started(); started != 0 {
		t.Errorf("started %d runners, want 0", started)
	}
}

func TestSupervisorWaitIdleWaitsForARunningTask(t *testing.T) {
	b := newBench(t, "wait-for-cancel")
	taskID := b.server.QueueTask("Take your time.")
	b.start()
	b.file("start-" + taskID + ".json")

	if b.supervisor.WaitIdle(t.Context(), 20*time.Millisecond) {
		t.Error("WaitIdle() with a task running = true, want false after the wait")
	}

	answered := make(chan bool, 1)
	go func() { answered <- b.supervisor.WaitIdle(t.Context(), testWait) }()
	b.server.RequestTaskCancel(taskID)

	if got := <-answered; !got {
		t.Error("WaitIdle() after the task ended = false, want true")
	}
}
