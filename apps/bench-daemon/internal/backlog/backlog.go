// Package backlog keeps the metrics samples Dash has not yet acknowledged, so
// an outage leaves no gap once the bench reconnects. It holds about an hour of
// samples, drops the oldest beyond that, and keeps them in a file so a restart
// during an outage does not lose them.
package backlog

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// Window is how much history the backlog keeps while Dash is unreachable.
const Window = time.Hour

// Sample is one metrics sample, identified by when it was taken.
type Sample = standards.BenchMetricsV1Payload

// CapacityFor is how many samples taken every interval fit in Window, which is
// 120 at the default 30 seconds. An interval that is not positive gets one.
func CapacityFor(interval time.Duration) int {
	if interval <= 0 {
		return 1
	}
	return max(1, int((Window+interval-1)/interval))
}

// DefaultPath is where the backlog lives: metrics-backlog.jsonl in
// bench-daemon inside the absolute XDG_STATE_HOME, else inside
// .local/state under home. It is the same state home the hooks use, which
// getenv reads, and a relative XDG_STATE_HOME is ignored.
func DefaultPath(getenv func(string) string, home string) string {
	stateHome := getenv("XDG_STATE_HOME")
	if !strings.HasPrefix(stateHome, "/") {
		stateHome = filepath.Join(home, ".local", "state")
	}
	return filepath.Join(stateHome, "bench-daemon", "metrics-backlog.jsonl")
}

// record is one line of the file: a sample taken, or the time through which
// Dash has acknowledged samples.
type record struct {
	Sample      *Sample    `json:"sample,omitempty"`
	SentThrough *time.Time `json:"sentThrough,omitempty"`
}

// Buffer holds unacknowledged samples oldest first. Every change is appended
// to a file, which is rewritten to just the samples still held once it has
// grown to several times Buffer's capacity. It is safe for concurrent use.
type Buffer struct {
	path string

	mu       sync.Mutex
	capacity int
	samples  []Sample
	lines    int
}

// Open loads the backlog stored at path, which need not exist yet. An empty
// path keeps the samples in memory only. A line that
// cannot be read, such as the last one after a crash mid-write, is skipped and
// the file is rewritten without it. Samples beyond capacity are dropped,
// oldest first.
func Open(path string, capacity int) (*Buffer, error) {
	buffer := &Buffer{path: path, capacity: max(1, capacity)}
	if path == "" {
		return buffer, nil
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, fmt.Errorf("create the backlog directory: %w", err)
	}

	raw, err := os.ReadFile(path)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, fmt.Errorf("read the backlog: %w", err)
	}

	clean := buffer.load(raw)
	buffer.trim()
	if !clean || buffer.lines > len(buffer.samples) {
		if err := buffer.rewrite(); err != nil {
			return nil, err
		}
	}
	return buffer, nil
}

// load reads the file's lines into samples, counting every non-empty line in
// lines, and reports whether every line was
// readable and the file ended on a line break.
func (b *Buffer) load(raw []byte) bool {
	clean := len(raw) == 0 || raw[len(raw)-1] == '\n'
	var sentThrough time.Time

	for line := range bytes.SplitSeq(raw, []byte("\n")) {
		if len(bytes.TrimSpace(line)) == 0 {
			continue
		}
		b.lines++
		var parsed record
		if err := json.Unmarshal(line, &parsed); err != nil || (parsed.Sample == nil) == (parsed.SentThrough == nil) {
			clean = false
			continue
		}
		if parsed.SentThrough != nil {
			sentThrough = *parsed.SentThrough
			continue
		}
		b.samples = append(b.samples, *parsed.Sample)
	}

	b.samples = slices.DeleteFunc(b.samples, func(s Sample) bool { return !s.SampledAt.After(sentThrough) })
	slices.SortStableFunc(b.samples, func(x, y Sample) int { return x.SampledAt.Compare(y.SampledAt) })
	return clean
}

// Len is how many samples are waiting for Dash.
func (b *Buffer) Len() int {
	b.mu.Lock()
	defer b.mu.Unlock()
	return len(b.samples)
}

// Add keeps a new sample, dropping the oldest while more than capacity are
// held. The sample is held even when the error says it could not be written to
// the file.
func (b *Buffer) Add(sample Sample) error {
	b.mu.Lock()
	defer b.mu.Unlock()

	b.samples = append(b.samples, sample)
	b.trim()
	return b.append(record{Sample: &sample})
}

// Oldest is the sample that has waited longest, and false when none waits.
func (b *Buffer) Oldest() (Sample, bool) {
	b.mu.Lock()
	defer b.mu.Unlock()

	if len(b.samples) == 0 {
		return Sample{}, false
	}
	return b.samples[0], true
}

// Acknowledge forgets the samples taken at or before sampledAt, because Dash
// has answered for them. It does nothing for a sample already dropped.
func (b *Buffer) Acknowledge(sampledAt time.Time) error {
	b.mu.Lock()
	defer b.mu.Unlock()

	b.samples = slices.DeleteFunc(b.samples, func(s Sample) bool { return !s.SampledAt.After(sampledAt) })
	return b.append(record{SentThrough: &sampledAt})
}

// Resize changes how many samples are kept, dropping the oldest when the new
// capacity is smaller than what is held.
func (b *Buffer) Resize(capacity int) {
	b.mu.Lock()
	defer b.mu.Unlock()

	b.capacity = max(1, capacity)
	b.trim()
}

func (b *Buffer) trim() {
	if excess := len(b.samples) - b.capacity; excess > 0 {
		b.samples = slices.Delete(b.samples, 0, excess)
	}
}

func (b *Buffer) append(entry record) error {
	if b.path == "" {
		return nil
	}
	if b.lines >= 4*b.capacity+8 {
		return b.rewrite()
	}

	line, err := json.Marshal(entry)
	if err != nil {
		return fmt.Errorf("encode a backlog record: %w", err)
	}
	file, err := os.OpenFile(b.path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return fmt.Errorf("open the backlog: %w", err)
	}
	if _, err := file.Write(append(line, '\n')); err != nil {
		_ = file.Close()
		return fmt.Errorf("write the backlog: %w", err)
	}
	if err := file.Close(); err != nil {
		return fmt.Errorf("write the backlog: %w", err)
	}
	b.lines++
	return nil
}

// rewrite replaces the file with just the samples held, so a crash while it
// runs leaves the old file whole.
func (b *Buffer) rewrite() error {
	var content bytes.Buffer
	for _, sample := range b.samples {
		line, err := json.Marshal(record{Sample: &sample})
		if err != nil {
			return fmt.Errorf("encode a backlog record: %w", err)
		}
		content.Write(line)
		content.WriteByte('\n')
	}

	temporary := b.path + ".tmp"
	if err := os.WriteFile(temporary, content.Bytes(), 0o600); err != nil {
		return fmt.Errorf("write the backlog: %w", err)
	}
	if err := os.Rename(temporary, b.path); err != nil {
		return fmt.Errorf("replace the backlog: %w", err)
	}
	b.lines = len(b.samples)
	return nil
}
