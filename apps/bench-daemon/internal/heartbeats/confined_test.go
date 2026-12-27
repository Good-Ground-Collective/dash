package heartbeats_test

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
)

func TestAConfinedDirReadsNoHeartbeatThroughALinkedOutbox(t *testing.T) {
	base := t.TempDir()
	run, other := filepath.Join(base, "run"), filepath.Join(base, "other")
	theirs := filepath.Join(other, "outbox", "s-other.jsonl")
	for path, content := range map[string]string{theirs: `{"theirs":true}` + "\n"} {
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	for name, target := range map[string]string{
		filepath.Join(run, "folder", "outbox"):          filepath.Join(other, "outbox"),
		filepath.Join(run, "file", "outbox", "a.jsonl"): theirs,
	} {
		if err := os.MkdirAll(filepath.Dir(name), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(target, name); err != nil {
			t.Fatal(err)
		}
	}
	confined, err := files.OpenConfined(run)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = confined.Close() }()

	for _, root := range []string{"folder", "file"} {
		dir := heartbeats.Dir{Root: filepath.Join(run, root), Files: confined}
		history, err := dir.History()
		if len(history) != 0 || err == nil {
			t.Errorf("History() of the linked %s = %q, %v; want nothing and an error", root, history, err)
		}
		if waiting, err := dir.Waiting(); len(waiting) != 0 || err == nil {
			t.Errorf("Waiting() of the linked %s = %v, %v; want nothing and an error", root, waiting, err)
		}
	}
}
