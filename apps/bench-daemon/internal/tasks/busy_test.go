package tasks_test

import (
	"context"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

const testWait = 20 * time.Second

func TestBusyWaitIdleAnswersAtOnceWhenNothingRuns(t *testing.T) {
	var busy tasks.Busy

	if got := busy.WaitIdle(t.Context(), time.Hour); !got {
		t.Error("WaitIdle() with no task running = false, want true")
	}
}

func TestBusyWaitIdleGoesAheadWhenTheLastTaskEnds(t *testing.T) {
	var busy tasks.Busy
	if !busy.Enter(2) || !busy.Enter(2) {
		t.Fatal("Enter(2) twice = false, want two slots")
	}
	answered := make(chan bool, 1)
	go func() { answered <- busy.WaitIdle(t.Context(), testWait) }()
	waitFor(t, "the wait to hold new tasks back", func() bool { return !busy.HasRoom(3) })
	if busy.Enter(3) {
		t.Error("Enter(3) during a wait = true, want no new task to start")
	}

	busy.Leave()
	select {
	case got := <-answered:
		t.Fatalf("WaitIdle() = %v with a task still running, want it to wait", got)
	default:
	}
	busy.Leave()

	if got := <-answered; !got {
		t.Error("WaitIdle() after the last task ended = false, want true")
	}
	if !busy.HasRoom(2) {
		t.Error("HasRoom(2) after the wait = false, want tasks to start again")
	}
}

func TestBusyWaitIdleGivesUpAfterTheLongestWait(t *testing.T) {
	var busy tasks.Busy
	if !busy.Enter(2) {
		t.Fatal("Enter(2) = false, want a slot")
	}

	got := busy.WaitIdle(t.Context(), 10*time.Millisecond)

	if got {
		t.Error("WaitIdle() with a task still running = true, want false after the wait")
	}
	if running := busy.Running(); running != 1 {
		t.Errorf("Running() = %d, want 1", running)
	}
}

func TestBusyWaitIdleStopsWhenItsContextEnds(t *testing.T) {
	var busy tasks.Busy
	if !busy.Enter(2) {
		t.Fatal("Enter(2) = false, want a slot")
	}
	ctx, cancel := context.WithCancel(t.Context())
	answered := make(chan bool, 1)
	go func() { answered <- busy.WaitIdle(ctx, testWait) }()
	waitFor(t, "the wait to start", func() bool { return !busy.HasRoom(3) })

	cancel()

	if got := <-answered; got {
		t.Error("WaitIdle() after its context ended = true, want false")
	}
}

func TestBusyEnterRefusesPastTheLimit(t *testing.T) {
	var busy tasks.Busy

	got := []bool{busy.Enter(1), busy.Enter(1)}

	if diff := cmp.Diff([]bool{true, false}, got); diff != "" {
		t.Errorf("Enter(1) twice (-want +got):\n%s", diff)
	}
}

func TestBusyGrowAndLeaveNCountATasksWeight(t *testing.T) {
	var busy tasks.Busy
	if !busy.Enter(4) {
		t.Fatal("Enter(4) = false, want a slot")
	}

	busy.Grow(2)

	if got := busy.Running(); got != 3 {
		t.Errorf("Running() after Grow(2) = %d, want 3", got)
	}
	if got := []bool{busy.Enter(4), busy.Enter(4)}; !got[0] || got[1] {
		t.Errorf("Enter(4) twice beside 3 held = %v, want [true false]", got)
	}
	busy.LeaveN(3)
	if got := busy.Running(); got != 1 {
		t.Errorf("Running() after LeaveN(3) = %d, want 1", got)
	}
}
