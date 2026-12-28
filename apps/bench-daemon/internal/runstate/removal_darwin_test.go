package runstate_test

import (
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
)

const userImmutable = 0x2

func TestAnEntryThatCannotBeDeletedStopsNoOther(t *testing.T) {
	store := newStore(t)
	state := open(t, store, "task-1")
	inner := filepath.Join(state.Dir, "a", "b")
	if err := os.MkdirAll(inner, 0o700); err != nil {
		t.Fatal(err)
	}
	locked := filepath.Join(inner, "locked\nforged line")
	for _, path := range []string{locked, filepath.Join(inner, "free"), filepath.Join(state.Dir, "free")} {
		if err := os.WriteFile(path, nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	held, err := os.Open(locked)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = held.Close() }()
	if err := syscall.Fchflags(int(held.Fd()), userImmutable); err != nil {
		t.Fatal(err)
	}
	removeRun(t, store, "task-1")
	t.Cleanup(func() { _ = syscall.Fchflags(int(held.Fd()), 0) })

	for range 2 {
		err := store.DeleteRemoved(t.Context())
		if err == nil || strings.Contains(err.Error(), "\n") || !strings.Contains(err.Error(), `locked\nforged line`) {
			t.Errorf("DeleteRemoved() = %v, want one line about the locked file", err)
		}
		left := leftovers(t, store)
		if len(left) != 1 {
			t.Fatalf("left = %q, want only the folder of the locked file", left)
		}
		entries, err := os.ReadDir(filepath.Join(store.Dir, left[0]))
		if err != nil || len(entries) != 1 {
			t.Errorf("it holds %v, %v; want only the locked file", entries, err)
		}
	}

	if err := syscall.Fchflags(int(held.Fd()), 0); err != nil {
		t.Fatal(err)
	}
	deleteRemoved(t, store)
}
