package heartbeats

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
)

const cursorFixtures = "../../../../packages/hooks/src/services/relay-cursor-store/__tests__/fixtures"

func writeOutbox(t *testing.T, content []byte) (file string, inode uint64) {
	t.Helper()
	file = filepath.Join(t.TempDir(), "s1.jsonl")
	if err := os.WriteFile(file, content, 0o644); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(file)
	if err != nil {
		t.Fatal(err)
	}
	return file, inodeOf(info)
}

func numberedLines(from, to int) []byte {
	var lines strings.Builder
	for seq := from; seq <= to; seq++ {
		fmt.Fprintf(&lines, `{"payload":{"sessionId":"s1","seq":%d}}`+"\n", seq)
	}
	return []byte(lines.String())
}

func seqs(b *batch) []int64 {
	var got []int64
	for _, e := range b.entries {
		got = append(got, *e.seq)
	}
	return got
}

func TestReadBatchStartsOverWhenTheCursorOffsetIsBeyondTheFile(t *testing.T) {
	file, inode := writeOutbox(t, numberedLines(0, 2))
	acked := int64(0)

	got, err := readBatch(files.Host{}, file, Cursor{Inode: inode, Offset: 100_000, AckedSeq: &acked})
	if err != nil {
		t.Fatal(err)
	}

	if got.startOffset != 0 {
		t.Errorf("batch starts at %d, want 0 for a cursor past the end of the file", got.startOffset)
	}
	if diff := cmp.Diff([]int64{1, 2}, seqs(got)); diff != "" {
		t.Errorf("seqs read differ, want those after ackedSeq 0 (-want +got):\n%s", diff)
	}
}

func TestReadBatchPassesOverALineLongerThanOneReadAndCarriesOn(t *testing.T) {
	long := bytes.Repeat([]byte("a"), maxBytes+10)
	content := slices.Concat(long, []byte("\n"), numberedLines(0, 1))
	file, inode := writeOutbox(t, content)

	first, err := readBatch(files.Host{}, file, Cursor{})
	if err != nil {
		t.Fatal(err)
	}
	if len(first.entries) != 0 || first.endOffset != maxBytes || !slices.Equal(first.unreadableOffsets, []int64{0}) {
		t.Fatalf("first batch = %d entries ending at %d, unreadable %v, want none, ending at %d, unreadable [0]", len(first.entries), first.endOffset, first.unreadableOffsets, maxBytes)
	}

	second, err := readBatch(files.Host{}, file, Cursor{Inode: inode, Offset: first.endOffset})
	if err != nil {
		t.Fatal(err)
	}
	if diff := cmp.Diff([]int64{0, 1}, seqs(second)); diff != "" {
		t.Errorf("seqs after the long line differ (-want +got):\n%s", diff)
	}
}

func TestReadBatchMovesPastAFullReadWithNoNewline(t *testing.T) {
	file, _ := writeOutbox(t, bytes.Repeat([]byte("a"), maxBytes))

	got, err := readBatch(files.Host{}, file, Cursor{})
	if err != nil {
		t.Fatal(err)
	}

	if got.endOffset != maxBytes || len(got.entries) != 0 {
		t.Errorf("batch = %d entries ending at %d, want none, ending at %d so the read moves on", len(got.entries), got.endOffset, maxBytes)
	}
}

func copyFixture(t *testing.T, dir Dir, fixture, stem string) {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join(cursorFixtures, fixture))
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(dir.Cursors(), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(dir.cursorFile(stem), raw, 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestLoadCursorReadsWhatTheHooksWrite(t *testing.T) {
	acked := int64(7)
	tests := []struct {
		fixture string
		want    Cursor
	}{
		{"cursor-acked.json", Cursor{Inode: 4242, Offset: 311, AckedSeq: &acked}},
		{"cursor-no-ack.json", Cursor{Inode: 4242, Offset: 120}},
	}
	for _, tt := range tests {
		t.Run(tt.fixture, func(t *testing.T) {
			dir := Dir{Root: t.TempDir()}
			copyFixture(t, dir, tt.fixture, "s1")

			if diff := cmp.Diff(tt.want, dir.loadCursor("s1")); diff != "" {
				t.Errorf("cursor read from %s differs (-want +got):\n%s", tt.fixture, diff)
			}
		})
	}
}

func TestSaveCursorWritesWhatTheHooksRead(t *testing.T) {
	acked := int64(7)
	tests := []struct {
		fixture string
		cursor  Cursor
	}{
		{"cursor-acked.json", Cursor{Inode: 4242, Offset: 311, AckedSeq: &acked}},
		{"cursor-no-ack.json", Cursor{Inode: 4242, Offset: 120}},
	}
	for _, tt := range tests {
		t.Run(tt.fixture, func(t *testing.T) {
			dir := Dir{Root: t.TempDir()}
			if err := dir.saveCursor("s1", tt.cursor); err != nil {
				t.Fatal(err)
			}

			written, err := os.ReadFile(dir.cursorFile("s1"))
			if err != nil {
				t.Fatal(err)
			}
			fixture, err := os.ReadFile(filepath.Join(cursorFixtures, tt.fixture))
			if err != nil {
				t.Fatal(err)
			}
			var gotJSON, wantJSON map[string]any
			if err := json.Unmarshal(written, &gotJSON); err != nil {
				t.Fatalf("cursor %s is not JSON: %v", written, err)
			}
			if err := json.Unmarshal(fixture, &wantJSON); err != nil {
				t.Fatal(err)
			}
			if diff := cmp.Diff(wantJSON, gotJSON); diff != "" {
				t.Errorf("cursor written differs from the hooks' fixture %s (-want +got):\n%s", tt.fixture, diff)
			}
		})
	}
}

func TestReadBatchReadsAResumedSessionFromTheStartOfItsNewOutbox(t *testing.T) {
	dir := Dir{Root: t.TempDir()}
	copyFixture(t, dir, "cursor-acked.json", "s1")
	file, _ := writeOutbox(t, numberedLines(0, 9))

	got, err := readBatch(files.Host{}, file, dir.loadCursor("s1"))
	if err != nil {
		t.Fatal(err)
	}

	if got.startOffset != 0 {
		t.Errorf("batch starts at %d, want 0 for an outbox with a new inode", got.startOffset)
	}
	if diff := cmp.Diff([]int64{8, 9}, seqs(got)); diff != "" {
		t.Errorf("seqs read differ, want those after ackedSeq 7 (-want +got):\n%s", diff)
	}
}
