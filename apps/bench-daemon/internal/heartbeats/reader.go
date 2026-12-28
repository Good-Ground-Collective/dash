package heartbeats

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"slices"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runscope"
)

const (
	// maxLines matches the most heartbeats Mission Control's batch route takes at once.
	maxLines = 100

	// maxBytes is well over a full batch of outbox lines, which stay under 4 KB each.
	maxBytes = 1024 * 1024
)

// entry is one outbox line to send, with its seq when the line has one.
type entry struct {
	line []byte
	seq  *int64
}

// batch is the complete lines after a session's cursor, up to one batch's worth.
type batch struct {
	inode uint64

	// startOffset is where reading began: the cursor's offset, or 0 for a file
	// the cursor does not describe.
	startOffset int64

	// endOffset is just past the last complete line read. A line still being
	// written is left for the next read.
	endOffset int64

	entries []entry

	// size is how long the file was when it was read.
	size int64

	// refused counts the lines taken out because the run may not send them.
	refused int

	// unreadableOffsets are the byte offsets of lines that are not JSON, which
	// are skipped rather than sent.
	unreadableOffsets []int64
}

// readBatch reads the batch after cursor from the outbox file at path. It
// returns nil when the file does not exist.
func readBatch(from files.FS, path string, cursor Cursor) (*batch, error) {
	file, err := from.Open(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("open outbox: %w", err)
	}
	defer func() { _ = file.Close() }()

	info, err := file.Stat()
	if err != nil {
		return nil, fmt.Errorf("stat outbox: %w", err)
	}
	inode, size := inodeOf(info), info.Size()

	start := int64(0)
	if cursor.Inode == inode && cursor.Offset <= size {
		start = cursor.Offset
	}
	buffer := make([]byte, min(size-start, maxBytes))
	if _, err := file.ReadAt(buffer, start); err != nil && !errors.Is(err, io.EOF) {
		return nil, fmt.Errorf("read outbox: %w", err)
	}
	read := parseBatch(buffer, inode, start, cursor.AckedSeq)
	read.size = size
	return read, nil
}

// admit takes out of the batch the lines the scope refuses. The batch still ends
// after them, so the cursor moves past them.
func (b *batch) admit(scope runscope.Scope) {
	read := len(b.entries)
	b.entries = slices.DeleteFunc(b.entries, func(e entry) bool { return !scope.AdmitsHeartbeat(e.line) })
	b.refused = read - len(b.entries)
}

// onlyRefused says whether the rest of the file held nothing but lines that were
// refused.
func (b *batch) onlyRefused() bool {
	return b.refused > 0 && len(b.entries) == 0 && len(b.unreadableOffsets) == 0 && b.endOffset >= b.size
}

func parseBatch(buffer []byte, inode uint64, start int64, ackedSeq *int64) *batch {
	result := &batch{inode: inode, startOffset: start, endOffset: start}

	position := 0
	for len(result.entries) < maxLines {
		newline := bytes.IndexByte(buffer[position:], '\n')
		if newline < 0 {
			break
		}
		result.take(buffer[position:position+newline], start+int64(position), ackedSeq)
		position += newline + 1
	}

	if position == 0 && len(buffer) == maxBytes {
		result.unreadableOffsets = append(result.unreadableOffsets, start)
		position = len(buffer)
	}
	result.endOffset = start + int64(position)
	return result
}

func (b *batch) take(line []byte, offset int64, ackedSeq *int64) {
	if len(bytes.TrimSpace(line)) == 0 {
		return
	}
	if !json.Valid(line) {
		b.unreadableOffsets = append(b.unreadableOffsets, offset)
		return
	}

	seq := seqOf(line)
	if seq != nil && ackedSeq != nil && *seq <= *ackedSeq {
		return
	}
	b.entries = append(b.entries, entry{line: bytes.Clone(line), seq: seq})
}

func seqOf(line []byte) *int64 {
	var numbered struct {
		Payload struct {
			Seq *int64 `json:"seq"`
		} `json:"payload"`
	}
	if err := json.Unmarshal(line, &numbered); err != nil || numbered.Payload.Seq == nil || *numbered.Payload.Seq < 0 {
		return nil
	}
	return numbered.Payload.Seq
}

// advance moves the cursor past the batch, remembering the highest seq in it.
func (c Cursor) advance(b *batch) Cursor {
	highest := int64(-1)
	if c.AckedSeq != nil {
		highest = *c.AckedSeq
	}
	for _, sent := range b.entries {
		if sent.seq != nil {
			highest = max(highest, *sent.seq)
		}
	}

	next := Cursor{Inode: b.inode, Offset: b.endOffset}
	if highest >= 0 {
		next.AckedSeq = &highest
	}
	return next
}
