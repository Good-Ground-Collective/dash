//go:build unix

package tasks_test

import (
	"errors"
	"strconv"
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
