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
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// leftoverRunner is a helper runner started in a process group of its own.
type leftoverRunner struct {
	pid  int
	gone <-chan struct{}
}

// startLeftoverRunner starts the helper behaviour in a process group of its
// own, as the daemon does, and waits until it says it is ready. It is reaped
// when it ends and its group is killed when the test ends.
func startLeftoverRunner(t *testing.T, behaviour string) leftoverRunner {
	t.Helper()

	out := t.TempDir()
	command := exec.Command(os.Args[0], behaviour)
	command.Env = append(os.Environ(), helperVariable+"=1", outputVariable+"="+out)
	command.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	if err := command.Start(); err != nil {
		t.Fatalf("start the leftover runner: %v", err)
	}
	pid := command.Process.Pid
	gone := make(chan struct{})
	go func() {
		_ = command.Wait()
		close(gone)
	}()
	t.Cleanup(func() {
		if err := syscall.Kill(-pid, syscall.SIGKILL); err != nil && !errors.Is(err, syscall.ESRCH) {
			t.Errorf("kill the leftover runner's group: %v", err)
		}
		<-gone
	})
	if behaviour != "sleep" {
		waitFor(t, "the leftover runner to be ready", func() bool {
			_, err := os.Stat(filepath.Join(out, readyFile))
			return err == nil
		})
	}
	return leftoverRunner{pid: pid, gone: gone}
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

func holdLeftover(t *testing.T, behaviour string, runner func(pid int) tasks.RunnerProcess) (leftover, leftoverRunner) {
	t.Helper()

	b, workspaces, root := scratchBench(t, "done")
	workspaces.LeftoverGrace = 200 * time.Millisecond
	taskID := b.server.QueueTask("Held when the daemon died.")
	if _, err := b.link.Link.ClaimTask(t.Context(), taskID); err != nil {
		t.Fatalf("ClaimTask(%s) failed: %v", taskID, err)
	}
	started := startLeftoverRunner(t, behaviour)
	pid := started.pid
	dir := filepath.Join(root, taskID)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	process := runner(pid)
	entry := tasks.LedgerEntry{TaskID: taskID, Dir: dir, Runner: &process}
	if err := (&tasks.Ledger{Path: filepath.Join(root, "ledger.json")}).Add(entry); err != nil {
		t.Fatal(err)
	}
	return leftover{b: b, root: root, dir: dir, taskID: taskID}, started
}

func TestSupervisorStopsARunnerAnEarlierDaemonLeftBeforeItRemovesItsFolder(t *testing.T) {
	left, runner := holdLeftover(t, "sleep", func(pid int) tasks.RunnerProcess {
		process, err := tasks.NewRunnerProcess(pid)
		if err != nil {
			t.Fatalf("NewRunnerProcess(%d) failed: %v", pid, err)
		}
		return process
	})
	if groupIsGone(runner.pid) {
		t.Fatalf("the leftover runner's group %d is not running before the sweep", runner.pid)
	}
	goneAtReport := make(chan bool, 1)
	left.b.link.beforeResult = func() {
		select {
		case goneAtReport <- groupIsGone(runner.pid):
		default:
		}
	}
	left.b.start()

	got := left.b.waitForResult().Payload

	if !<-goneAtReport {
		t.Errorf("the leftover runner's group %d was still running when the task was reported", runner.pid)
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
	left, runner := holdLeftover(t, "sleep", func(pid int) tasks.RunnerProcess {
		return tasks.RunnerProcess{PID: pid, Group: pid, Started: "started-by-another-process"}
	})
	left.b.start()

	got := left.b.waitForResult().Payload

	if got.TaskID != left.taskID || got.Failure == nil || got.Failure.Code != "daemon_restarted" {
		t.Errorf("result = %q %+v, want task %s failed daemon_restarted", got.TaskID, got.Failure, left.taskID)
	}
	if groupIsGone(runner.pid) {
		t.Errorf("the group %d was signalled although its process is not the recorded runner", runner.pid)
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

func TestSupervisorKillsALeftoverRunnerThatIgnoresTheRequestToEnd(t *testing.T) {
	left, runner := holdLeftover(t, "ignore-term", func(pid int) tasks.RunnerProcess {
		process, err := tasks.NewRunnerProcess(pid)
		if err != nil {
			t.Fatalf("NewRunnerProcess(%d) failed: %v", pid, err)
		}
		return process
	})
	left.b.start()

	left.b.waitForResult()

	waitFor(t, "the leftover runner's group to be killed", func() bool { return groupIsGone(runner.pid) })
	if _, err := os.Stat(left.dir); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("Stat(%s) = %v, want the folder removed", left.dir, err)
	}
}

func TestSupervisorStopsALeftoverGroupWhoseLeaderIsGone(t *testing.T) {
	left, runner := holdLeftover(t, "leave-group", func(pid int) tasks.RunnerProcess {
		return tasks.RunnerProcess{PID: pid, Group: pid, Started: "when-the-leader-started"}
	})
	waitFor(t, "the group's leader to be gone", func() bool {
		select {
		case <-runner.gone:
			return true
		default:
			return false
		}
	})
	if groupIsGone(runner.pid) {
		t.Fatalf("the group %d is not running before the sweep", runner.pid)
	}
	left.b.start()

	left.b.waitForResult()

	waitFor(t, "the leftover group to be stopped", func() bool { return groupIsGone(runner.pid) })
	if _, err := os.Stat(left.dir); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("Stat(%s) = %v, want the folder removed", left.dir, err)
	}
}
