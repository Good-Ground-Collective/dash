package heartbeats

import (
	"os"
	"path/filepath"
	"testing"
)

func TestHistoryReadsEveryCompleteLineOfEveryOutboxWithoutTouchingCursors(t *testing.T) {
	dir := Dir{Root: t.TempDir()}
	if err := os.MkdirAll(dir.Outbox(), 0o755); err != nil {
		t.Fatal(err)
	}
	files := map[string]string{
		"a.jsonl": "{\"n\":1}\nnot json\n{\"n\":2}\n{\"n\":3",
		"b.jsonl": "{\"n\":4}\n",
	}
	for name, content := range files {
		if err := os.WriteFile(filepath.Join(dir.Outbox(), name), []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	history, err := dir.History()
	if err != nil {
		t.Fatalf("History() failed: %v", err)
	}
	if len(history) != 3 {
		t.Errorf("History() = %d lines, want the 3 complete JSON lines", len(history))
	}
	if _, err := os.Stat(dir.Cursors()); err == nil {
		t.Error("History() created the cursor directory, want it to only read")
	}
}

func TestHistoryOfAnEmptyStateIsNothing(t *testing.T) {
	history, err := Dir{Root: t.TempDir()}.History()
	if err != nil || len(history) != 0 {
		t.Errorf("History() = %d lines, %v, want none and no error", len(history), err)
	}
}
