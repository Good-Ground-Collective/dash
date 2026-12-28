package heartbeats

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
)

// History reads every complete heartbeat line in every session's outbox file,
// whatever the cursors say has been sent. It only reads: no cursor moves and
// nothing is sent. A line that is not JSON, or is still being written, is
// left out. A file that cannot be read is reported in the error, and the
// heartbeats of the others are still returned. When Files is set, the outboxes
// are a task run's, and historyBytes bounds what is read of all of them
// together. Only what the Gate takes is answered.
func (d Dir) History() ([]json.RawMessage, error) {
	stems, scope, err := (&Forwarder{Dir: d}).outboxStems()
	if err != nil {
		return nil, err
	}

	var history []json.RawMessage
	var problems []error
	left := int64(historyBytes)
	for _, stem := range stems {
		limit := int64(historyBytes)
		if d.Files != nil {
			limit = left
		}
		content, err := d.latest(d.outboxFile(stem), limit)
		if errors.Is(err, fs.ErrNotExist) || d.passedOverLink(stem, err) {
			continue
		}
		if err != nil {
			problems = append(problems, fmt.Errorf("read outbox: %w", err))
			continue
		}
		left -= int64(len(content))

		complete := content[:bytes.LastIndexByte(content, '\n')+1]
		for line := range bytes.SplitSeq(complete, []byte("\n")) {
			if len(bytes.TrimSpace(line)) > 0 && json.Valid(line) && scope.AdmitsHeartbeat(line) {
				history = append(history, bytes.Clone(line))
			}
		}
	}
	return history, errors.Join(problems...)
}

// historyBytes is how much of the end of one outbox is read for its history.
const historyBytes = 16 << 20

// latest reads the end of the file, which holds what a session said last.
func (d Dir) latest(path string, limit int64) ([]byte, error) {
	file, err := d.files().Open(path)
	if err != nil {
		return nil, err
	}
	defer func() { _ = file.Close() }()

	info, err := file.Stat()
	if err != nil {
		return nil, err
	}
	start := max(info.Size()-limit, 0)
	content := make([]byte, info.Size()-start)
	read, err := file.ReadAt(content, start)
	if err != nil && !errors.Is(err, io.EOF) {
		return nil, err
	}
	return content[:read], nil
}
