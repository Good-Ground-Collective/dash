package atomicfile_test

import (
	"os"
	"path/filepath"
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
