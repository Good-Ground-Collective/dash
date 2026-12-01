package heartbeats

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
)

// History reads every complete heartbeat line in every session's outbox file,
// whatever the cursors say has been sent. It only reads: no cursor moves and
// nothing is sent. A line that is not JSON, or is still being written, is
// left out. A file that cannot be read is reported in the error, and the
// heartbeats of the others are still returned.
func (d Dir) History() ([]json.RawMessage, error) {
	paths, err := filepath.Glob(filepath.Join(d.Outbox(), "*.jsonl"))
	if err != nil {
		return nil, fmt.Errorf("list outbox: %w", err)
	}

	var history []json.RawMessage
	var problems []error
	for _, path := range paths {
		content, err := os.ReadFile(path)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			problems = append(problems, fmt.Errorf("read outbox: %w", err))
			continue
		}

		complete := content[:bytes.LastIndexByte(content, '\n')+1]
		for line := range bytes.SplitSeq(complete, []byte("\n")) {
			if len(bytes.TrimSpace(line)) > 0 && json.Valid(line) {
				history = append(history, bytes.Clone(line))
			}
		}
	}
	return history, errors.Join(problems...)
}
