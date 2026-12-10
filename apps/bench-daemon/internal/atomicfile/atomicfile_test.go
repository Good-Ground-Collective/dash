package atomicfile_test

import (
	"os"
	"path/filepath"
	"strconv"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
)

func TestWriteReplacesTheFileWithTheModeAndLeavesNoTemporaryFile(t *testing.T) {
	target := filepath.Join(t.TempDir(), "nested", "state.json")

	for _, content := range []string{"first", "second"} {
		if err := atomicfile.Write(target, []byte(content), 0o600); err != nil {
			t.Fatalf("Write(%q) failed: %v", content, err)
		}
	}

	raw, err := os.ReadFile(target)
	if err != nil || string(raw) != "second" {
		t.Fatalf("file = %q, %v; want second", raw, err)
	}
	info, err := os.Stat(target)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Errorf("mode = %v, want 0600", info.Mode().Perm())
	}
	entries, err := os.ReadDir(filepath.Dir(target))
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 {
		t.Errorf("folder holds %d entries, want only the file", len(entries))
	}
}

func TestWriteFailsWhenTheFolderCannotBeCreated(t *testing.T) {
	blocker := filepath.Join(t.TempDir(), "file")
	if err := os.WriteFile(blocker, nil, 0o600); err != nil {
		t.Fatal(err)
	}

	if err := atomicfile.Write(filepath.Join(blocker, "x.json"), []byte("x"), 0o600); err == nil {
		t.Error("Write() under a file = nil, want an error")
	}
}

func TestWriteIgnoresALinkAtTheOldPredictableName(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "state.json")
	sentinel := filepath.Join(t.TempDir(), "sentinel")
	if err := os.WriteFile(sentinel, []byte("untouched"), 0o644); err != nil {
		t.Fatal(err)
	}
	old := filepath.Join(dir, "."+filepath.Base(target)+"."+strconv.Itoa(os.Getpid())+".tmp")
	if err := os.Symlink(sentinel, old); err != nil {
		t.Fatal(err)
	}

	if err := atomicfile.Write(target, []byte("new"), 0o600); err != nil {
		t.Fatalf("Write() = %v", err)
	}

	content, err := os.ReadFile(sentinel)
	if err != nil {
		t.Fatalf("ReadFile(%s) = %v", sentinel, err)
	}
	info, err := os.Stat(sentinel)
	if err != nil {
		t.Fatalf("Stat(%s) = %v", sentinel, err)
	}
	if string(content) != "untouched" {
		t.Errorf("sentinel content = %q, want %q", content, "untouched")
	}
	if got := info.Mode().Perm(); got != 0o644 {
		t.Errorf("sentinel mode = %v, want %v", got, os.FileMode(0o644))
	}
	got, err := os.ReadFile(target)
	if err != nil {
		t.Fatalf("ReadFile(%s) = %v", target, err)
	}
	targetInfo, err := os.Stat(target)
	if err != nil {
		t.Fatalf("Stat(%s) = %v", target, err)
	}
	if string(got) != "new" {
		t.Errorf("target content = %q, want %q", got, "new")
	}
	if mode := targetInfo.Mode().Perm(); mode != 0o600 {
		t.Errorf("target mode = %v, want %v", mode, os.FileMode(0o600))
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range entries {
		if entry.Name() != "state.json" && entry.Name() != filepath.Base(old) {
			t.Errorf("stray file %q left in the folder", entry.Name())
		}
	}
}
