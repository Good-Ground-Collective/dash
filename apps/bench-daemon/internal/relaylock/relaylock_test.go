package relaylock_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/relaylock"
)

func TestLockIsHeldFromAcquireUntilRelease(t *testing.T) {
	lock := relaylock.Lock{PIDPath: filepath.Join(t.TempDir(), "relay.pid")}

	acquired, err := lock.Acquire(t.Context())
	if err != nil || !acquired {
		t.Fatalf("Acquire() = %t, %v, want true", acquired, err)
	}
	if !lock.Held() {
		t.Error("Held() = false after Acquire(), want true")
	}
	if got := readPID(t, lock.PIDPath); got != os.Getpid() {
		t.Errorf("pid file holds %d, want this process %d", got, os.Getpid())
	}

	if err := lock.Release(t.Context()); err != nil {
		t.Fatalf("Release() failed: %v", err)
	}
	if lock.Held() {
		t.Error("Held() = true after Release(), want false")
	}
}

func TestAcquireIsRefusedWhileAnotherLiveProcessHoldsIt(t *testing.T) {
	lock := relaylock.Lock{PIDPath: filepath.Join(t.TempDir(), "relay.pid")}
	other := startSleeper(t)
	writePID(t, lock.PIDPath, other.Process.Pid)

	acquired, err := lock.Acquire(t.Context())

	if err != nil || acquired {
		t.Errorf("Acquire() = %t, %v, want false", acquired, err)
	}
	if got := readPID(t, lock.PIDPath); got != other.Process.Pid {
		t.Errorf("pid file holds %d, want the holder %d left untouched", got, other.Process.Pid)
	}
}

func TestAcquireTakesOverFromAProcessThatExited(t *testing.T) {
	lock := relaylock.Lock{PIDPath: filepath.Join(t.TempDir(), "relay.pid")}
	dead := startSleeper(t)
	if err := dead.Process.Kill(); err != nil {
		t.Fatal(err)
	}
	_ = dead.Wait()
	writePID(t, lock.PIDPath, dead.Process.Pid)

	acquired, err := lock.Acquire(t.Context())

	if err != nil || !acquired {
		t.Errorf("Acquire() = %t, %v, want true", acquired, err)
	}
}

func TestReleaseLeavesAClaimAnotherProcessHolds(t *testing.T) {
	lock := relaylock.Lock{PIDPath: filepath.Join(t.TempDir(), "relay.pid")}
	other := startSleeper(t)
	writePID(t, lock.PIDPath, other.Process.Pid)

	if err := lock.Release(t.Context()); err != nil {
		t.Fatalf("Release() failed: %v", err)
	}

	if !lock.Held() {
		t.Error("Held() = false after another process's claim was released by us, want it kept")
	}
}

func startSleeper(t *testing.T) *exec.Cmd {
	t.Helper()
	command := exec.CommandContext(t.Context(), "sleep", "60")
	if err := command.Start(); err != nil {
		t.Fatalf("start a process to hold the claim: %v", err)
	}
	t.Cleanup(func() { _ = command.Process.Kill(); _ = command.Wait() })
	return command
}

func writePID(t *testing.T, path string, pid int) {
	t.Helper()
	if err := os.WriteFile(path, []byte(strconv.Itoa(pid)), 0o644); err != nil {
		t.Fatal(err)
	}
}

func readPID(t *testing.T, path string) int {
	t.Helper()
	text, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	pid, err := strconv.Atoi(string(text))
	if err != nil {
		t.Fatalf("pid file holds %q: %v", text, err)
	}
	return pid
}
