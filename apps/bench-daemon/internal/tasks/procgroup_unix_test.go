//go:build unix

package tasks_test

import (
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

func TestSupervisorKillsTheWholeProcessGroupOfARunnerThatIgnoresCancel(t *testing.T) {
	b := newBench(t, "stubborn")
	b.supervisor.CancelGrace = 100 * time.Millisecond
	taskID := b.server.QueueTask("stuck")
	b.start()

	pid, err := strconv.Atoi(b.file("grandchild-" + taskID + ".pid"))
	if err != nil {
		t.Fatalf("read the grandchild's pid: %v", err)
	}
	if err := syscall.Kill(pid, 0); err != nil {
		t.Fatalf("the grandchild %d is not running before the cancel: %v", pid, err)
	}

	b.server.RequestTaskCancel(taskID)

	if got := b.waitForResult().Payload.Outcome; got != standards.TaskResultV1PayloadOutcomeCancelled {
		t.Errorf("outcome = %q, want cancelled", got)
	}
	waitFor(t, "the grandchild to be gone", func() bool {
		return errors.Is(syscall.Kill(pid, 0), syscall.ESRCH)
	})
}

func TestSupervisorKillsTheWholeProcessGroupOfARunnerThatIgnoresARevocation(t *testing.T) {
	b := newBench(t, "stubborn")
	b.supervisor.CancelGrace = 100 * time.Millisecond
	taskID := b.server.QueueTask("stuck")
	b.start()

	pid, err := strconv.Atoi(b.file("grandchild-" + taskID + ".pid"))
	if err != nil {
		t.Fatalf("read the grandchild's pid: %v", err)
	}
	if err := syscall.Kill(pid, 0); err != nil {
		t.Fatalf("the grandchild %d is not running before the revocation: %v", pid, err)
	}

	b.server.RevokeTaskCredentials(taskID)

	b.wantRevoked(b.waitForResult().Payload)
	waitFor(t, "the grandchild to be gone", func() bool {
		return errors.Is(syscall.Kill(pid, 0), syscall.ESRCH)
	})
}

// longEarlier is more earlier turns than a pipe holds, so the start line cannot
// be written to a runner that does not read.
func longEarlier() []standards.TaskAssignedV1PayloadEarlierElem {
	answer := strings.Repeat("a", 64<<10)
	var earlier []standards.TaskAssignedV1PayloadEarlierElem
	for range 10 {
		earlier = append(earlier, standards.TaskAssignedV1PayloadEarlierElem{Question: "q", Answer: answer})
	}
	return earlier
}

func waitForProcessGone(t *testing.T, b *bench, taskID string) {
	t.Helper()

	pid, err := strconv.Atoi(b.file("pid-" + taskID + ".txt"))
	if err != nil {
		t.Fatalf("read the runner's pid: %v", err)
	}
	waitFor(t, "the runner to be killed", func() bool {
		return errors.Is(syscall.Kill(pid, 0), syscall.ESRCH)
	})
}

func TestSupervisorKillsARunnerThatNeverReadsItsStartLineAtTheTimeLimit(t *testing.T) {
	b := newBench(t, "deaf")
	b.link.earlier = longEarlier()
	timers := make(chan *time.Timer, 1)
	b.supervisor.LimitTimer = func(d time.Duration) *time.Timer {
		timer := time.NewTimer(d)
		timers <- timer
		return timer
	}
	taskID := b.server.QueueTask("forever")
	b.start()

	limit := <-timers
	waitFor(t, "the runner to write its process id", func() bool {
		written, err := os.ReadFile(filepath.Join(b.out, "pid-"+taskID+".txt"))
		return err == nil && len(written) > 0
	})
	limit.Reset(0)

	got := b.waitForResult().Payload
	if got.Outcome != standards.TaskResultV1PayloadOutcomeFailed || got.Failure == nil || got.Failure.Code != "time_limit" {
		t.Errorf("result = %q %+v, want failed time_limit", got.Outcome, got.Failure)
	}
	waitForProcessGone(t, b, taskID)
	if results := b.server.TaskResults(); len(results) != 1 {
		t.Errorf("reported %d results, want 1", len(results))
	}
}

func TestSupervisorKillsARunnerThatNeverReadsItsInputWhenTheOwnerCancels(t *testing.T) {
	b := newBench(t, "deaf")
	b.link.earlier = longEarlier()
	taskID := b.server.QueueTask("stuck")
	b.start()

	b.file("pid-" + taskID + ".txt")
	b.server.RequestTaskCancel(taskID)

	if got := b.waitForResult().Payload.Outcome; got != standards.TaskResultV1PayloadOutcomeCancelled {
		t.Errorf("outcome = %q, want cancelled", got)
	}
	waitForProcessGone(t, b, taskID)
}

func TestSupervisorKillsARunnerThatNeverReadsItsInputWhenTheLeaseIsLost(t *testing.T) {
	b := newBench(t, "deaf")
	b.link.earlier = longEarlier()
	taskID := b.server.QueueTask("stuck")
	b.start()

	b.file("pid-" + taskID + ".txt")
	b.server.ExpireTaskLease(taskID)

	waitForProcessGone(t, b, taskID)
	waitFor(t, "the workspace release", func() bool { return b.workspaces.wasReleased(taskID) })
	if results := b.server.TaskResults(); len(results) != 0 {
		t.Errorf("reported %d results after the lease was lost, want 0", len(results))
	}
}
