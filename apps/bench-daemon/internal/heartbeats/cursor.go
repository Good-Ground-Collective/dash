package heartbeats

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
)

// Cursor is how far Mission Control has acknowledged one session's outbox, in
// the file the hooks' relay keeps for it.
type Cursor struct {
	// Inode is the outbox file Offset belongs to. A different file is read from its start.
	Inode uint64 `json:"inode"`

	// Offset is the bytes of the outbox file acknowledged, always at a line end.
	Offset int64 `json:"offset"`

	// AckedSeq is the highest seq acknowledged. A line at or below it is not
	// sent again when a file is read from its start. Nil means none yet.
	AckedSeq *int64 `json:"ackedSeq"`
}

func (c Cursor) same(other Cursor) bool {
	if c.Inode != other.Inode || c.Offset != other.Offset {
		return false
	}
	if c.AckedSeq == nil || other.AckedSeq == nil {
		return c.AckedSeq == other.AckedSeq
	}
	return *c.AckedSeq == *other.AckedSeq
}

// loadCursor returns the session's cursor, or a fresh one at the start of the
// outbox when it has none or the file is damaged.
func (d Dir) loadCursor(stem string) Cursor {
	raw, err := os.ReadFile(d.cursorFile(stem))
	if err != nil {
		return Cursor{}
	}
	var cursor Cursor
	if err := json.Unmarshal(raw, &cursor); err != nil || cursor.Offset < 0 || (cursor.AckedSeq != nil && *cursor.AckedSeq < 0) {
		return Cursor{}
	}
	return cursor
}

// saveCursor writes to a temporary file and renames it, so a crash mid-write
// leaves the previous cursor whole.
func (d Dir) saveCursor(stem string, cursor Cursor) error {
	raw, err := json.Marshal(cursor)
	if err != nil {
		return fmt.Errorf("encode cursor: %w", err)
	}

	target := d.cursorFile(stem)
	temporary := target + "." + strconv.Itoa(os.Getpid()) + ".tmp"
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		return fmt.Errorf("create cursor directory: %w", err)
	}
	if err := os.WriteFile(temporary, raw, 0o644); err != nil {
		return fmt.Errorf("write cursor: %w", err)
	}
	if err := os.Rename(temporary, target); err != nil {
		return fmt.Errorf("save cursor: %w", err)
	}
	return nil
}

func (d Dir) removeCursor(stem string) error {
	if err := os.Remove(d.cursorFile(stem)); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("remove cursor: %w", err)
	}
	return nil
}
