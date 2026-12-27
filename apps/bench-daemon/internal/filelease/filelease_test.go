package filelease_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/filelease"
)

func TestHoldRunsOneHolderAtATime(t *testing.T) {
	lock := filelease.Lock{Path: filepath.Join(t.TempDir(), "state.lock"), Timeout: 10 * time.Second}

	var mu sync.Mutex
	inside, overlapped := 0, false
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			err := lock.Hold(t.Context(), func() error {
				mu.Lock()
				inside++
				overlapped = overlapped || inside > 1
				mu.Unlock()

				time.Sleep(2 * time.Millisecond)

				mu.Lock()
				inside--
				mu.Unlock()
				return nil
			})
			if err != nil {
				t.Errorf("Hold() failed: %v", err)
			}
		})
	}
	wg.Wait()

	if overlapped {
		t.Error("two holders ran work at the same time")
	}
}

func TestHoldTimesOutOnALiveLease(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state.lock")
	writeLease(t, path, "1")
	lock := filelease.Lock{Path: path, Timeout: 20 * time.Millisecond}

	err := lock.Hold(t.Context(), func() error { return nil })

	if !errors.Is(err, filelease.ErrTimeout) {
		t.Errorf("Hold() error = %v, want %v", err, filelease.ErrTimeout)
	}
}

func TestHoldTakesOverALeaseOlderThanStale(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state.lock")
	lease := writeLease(t, path, "4")
	old := time.Now().Add(-time.Minute)
	if err := os.Chtimes(lease, old, old); err != nil {
		t.Fatal(err)
	}
	lock := filelease.Lock{Path: path}

	ran := false
	err := lock.Hold(t.Context(), func() error { ran = true; return nil })

	if err != nil || !ran {
		t.Fatalf("Hold() = %v, ran = %t, want the work to run", err, ran)
	}
	if _, err := os.Stat(filepath.Join(path, "5.released")); err != nil {
		t.Errorf("generation 5 was not released: %v", err)
	}
	if _, err := os.Stat(lease); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("superseded lease still exists: %v", err)
	}
}

func TestHoldTakesOverAReleasedLease(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state.lock")
	lease := writeLease(t, path, "2")
	writeFile(t, lease+".released")
	lock := filelease.Lock{Path: path, Timeout: 20 * time.Millisecond}

	if err := lock.Hold(t.Context(), func() error { return nil }); err != nil {
		t.Errorf("Hold() after a release failed: %v", err)
	}
}

func TestHoldClearsAnEarlierVersionsLockFileOnceItIsOld(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state.lock")
	writeFile(t, path)
	lock := filelease.Lock{Path: path, Timeout: 20 * time.Millisecond}

	if err := lock.Hold(t.Context(), func() error { return nil }); !errors.Is(err, filelease.ErrTimeout) {
		t.Fatalf("Hold() with a fresh lock file error = %v, want %v", err, filelease.ErrTimeout)
	}

	old := time.Now().Add(-time.Minute)
	if err := os.Chtimes(path, old, old); err != nil {
		t.Fatal(err)
	}
	patient := filelease.Lock{Path: path}
	if err := patient.Hold(t.Context(), func() error { return nil }); err != nil {
		t.Errorf("Hold() with an old lock file failed: %v", err)
	}
}

func writeLease(t *testing.T, lockPath, name string) string {
	t.Helper()
	if err := os.MkdirAll(lockPath, 0o755); err != nil {
		t.Fatal(err)
	}
	lease := filepath.Join(lockPath, name)
	writeFile(t, lease)
	return lease
}

func writeFile(t *testing.T, path string) {
	t.Helper()
	if err := os.WriteFile(path, nil, 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestHoldBlockedByALiveLeaseReturnsSoonAfterCancel(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state.lock")
	writeLease(t, path, "1")
	lock := filelease.Lock{Path: path, Timeout: time.Minute}
	ctx, cancel := context.WithCancel(t.Context())

	returned := make(chan error, 1)
	go func() { returned <- lock.Hold(ctx, func() error { return nil }) }()
	time.Sleep(20 * time.Millisecond)
	cancel()

	select {
	case err := <-returned:
		if !errors.Is(err, context.Canceled) {
			t.Errorf("Hold() error = %v, want %v", err, context.Canceled)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("Hold() was still waiting for the lease 5 seconds after its context was cancelled")
	}
}
