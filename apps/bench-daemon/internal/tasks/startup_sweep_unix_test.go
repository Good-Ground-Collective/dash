//go:build unix

package tasks_test

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// startLeftoverRunner starts the helper runner in a process group of its own,
// as the daemon does, and answers its pid. It is reaped when it ends and
// killed when the test does.
func startLeftoverRunner(t *testing.T) int {
	t.Helper()

	command := exec.Command(os.Args[0], "sleep")
	command.Env = append(os.Environ(), helperVariable+"=1")
	command.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	if err := command.Start(); err != nil {
		t.Fatalf("start the leftover runner: %v", err)
	}
	pid := command.Process.Pid
	exited := make(chan error, 1)
	go func() { exited <- command.Wait() }()
	t.Cleanup(func() {
		if err := syscall.Kill(-pid, syscall.SIGKILL); err != nil && !errors.Is(err, syscall.ESRCH) {
			t.Errorf("kill the leftover runner's group: %v", err)
		}
		<-exited
	})
	return pid
}

func groupIsGone(pid int) bool {
	return errors.Is(syscall.Kill(-pid, 0), syscall.ESRCH)
}

type leftover struct {
	b      *bench
	root   string
	dir    string
	taskID string
}

func holdLeftover(t *testing.T, runner func(pid int) tasks.RunnerProcess) (leftover, int) {
	t.Helper()

	b, _, root := scratchBench(t, "done")
	taskID := b.server.QueueTask("Held when the daemon died.")
	if _, err := b.link.Link.ClaimTask(t.Context(), taskID); err != nil {
		t.Fatalf("ClaimTask(%s) failed: %v", taskID, err)
	}
	pid := startLeftoverRunner(t)
	dir := filepath.Join(root, taskID)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	process := runner(pid)
	entry := tasks.LedgerEntry{TaskID: taskID, Dir: dir, Runner: &process}
	if err := (&tasks.Ledger{Path: filepath.Join(root, "ledger.json")}).Add(entry); err != nil {
		t.Fatal(err)
	}
	return leftover{b: b, root: root, dir: dir, taskID: taskID}, pid
}

func TestSupervisorStopsARunnerAnEarlierDaemonLeftBeforeItRemovesItsFolder(t *testing.T) {
	left, pid := holdLeftover(t, func(pid int) tasks.RunnerProcess {
		process, err := tasks.NewRunnerProcess(pid)
		if err != nil {
			t.Fatalf("NewRunnerProcess(%d) failed: %v", pid, err)
		}
		return process
	})
	if groupIsGone(pid) {
		t.Fatalf("the leftover runner's group %d is not running before the sweep", pid)
	}
	goneAtReport := make(chan bool, 1)
	left.b.link.beforeResult = func() {
		select {
		case goneAtReport <- groupIsGone(pid):
		default:
		}
	}
	left.b.start()

	got := left.b.waitForResult().Payload

	if !<-goneAtReport {
		t.Errorf("the leftover runner's group %d was still running when the task was reported", pid)
	}
	if got.TaskID != left.taskID || got.Outcome != standards.TaskResultV1PayloadOutcomeFailed || got.Failure == nil || got.Failure.Code != "daemon_restarted" {
		t.Errorf("result = %q %q %+v, want task %s failed daemon_restarted", got.TaskID, got.Outcome, got.Failure, left.taskID)
	}
	if _, err := os.Stat(left.dir); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("Stat(%s) = %v, want the folder removed", left.dir, err)
	}
	if diff := cmp.Diff([]tasks.LedgerEntry{}, ledgerEntries(t, left.root)); diff != "" {
		t.Errorf("ledger (-want +got):\n%s", diff)
	}
}

func TestSupervisorLeavesAProcessAloneWhenItIsNotTheRunnerTheLedgerRecorded(t *testing.T) {
	left, pid := holdLeftover(t, func(pid int) tasks.RunnerProcess {
		return tasks.RunnerProcess{PID: pid, Group: pid, Started: "started-by-another-process"}
	})
	left.b.start()

	got := left.b.waitForResult().Payload

	if got.TaskID != left.taskID || got.Failure == nil || got.Failure.Code != "daemon_restarted" {
		t.Errorf("result = %q %+v, want task %s failed daemon_restarted", got.TaskID, got.Failure, left.taskID)
	}
	if groupIsGone(pid) {
		t.Errorf("the group %d was signalled although its process is not the recorded runner", pid)
	}
	if _, err := os.Stat(left.dir); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("Stat(%s) = %v, want the folder removed", left.dir, err)
	}
}

func TestSupervisorRecordsTheRunnerInTheLedgerWhileItRuns(t *testing.T) {
	b, _, root := scratchBench(t, "wait-for-cancel")
	taskID := b.server.QueueTask("Who is running?")
	b.start()
	b.file("start-" + taskID + ".json")

	launched, err := filepath.Glob(filepath.Join(b.out, launchPrefix+"*"))
	if err != nil || len(launched) != 1 {
		t.Fatalf("launch files = %v, %v, want one", launched, err)
	}
	pid, err := strconv.Atoi(strings.TrimSuffix(strings.TrimPrefix(filepath.Base(launched[0]), launchPrefix), ".txt"))
	if err != nil {
		t.Fatalf("read the runner's pid: %v", err)
	}
	want, err := tasks.NewRunnerProcess(pid)
	if err != nil {
		t.Fatalf("NewRunnerProcess(%d) failed: %v", pid, err)
	}

	var got []tasks.LedgerEntry
	waitFor(t, "the runner in the ledger", func() bool {
		got = ledgerEntries(t, root)
		return len(got) == 1 && got[0].Runner != nil
	})

	if diff := cmp.Diff(&want, got[0].Runner); diff != "" {
		t.Errorf("ledger runner (-want +got):\n%s", diff)
	}
}
