package heartbeats_test

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
)

func TestHistoryBoundsWhatItReadsAcrossAllOfARunsOutboxes(t *testing.T) {
	root := t.TempDir()
	line := `{"payload":{"pad":"` + strings.Repeat("a", 1<<19) + `"}}` + "\n"
	for i := range 5 {
		path := filepath.Join(root, "outbox", fmt.Sprintf("s%d.jsonl", i))
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(strings.Repeat(line, 7)), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	confined, err := files.OpenConfined(root)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = confined.Close() }()

	read := func(dir heartbeats.Dir) (total int) {
		history, err := dir.History()
		if err != nil {
			t.Fatal(err)
		}
		for _, entry := range history {
			total += len(entry)
		}
		return total
	}

	if got := read(heartbeats.Dir{Root: root, Files: confined}); got > 16<<20 || got < 15<<20 {
		t.Errorf("read %d bytes of a run's outboxes, want close to and at most 16 MiB", got)
	}
	if got := read(heartbeats.Dir{Root: root}); got < 17<<20 {
		t.Errorf("read %d bytes of the bench-wide outboxes, want all of them", got)
	}
}
