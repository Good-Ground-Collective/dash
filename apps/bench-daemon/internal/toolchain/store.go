package toolchain

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// ErrNotRecorded means no install has recorded a toolchain on this bench.
var ErrNotRecorded = errors.New("no toolchain has been recorded")

const maxReasonRunes = 500

// FileName is the toolchain record's name in the daemon's config folder.
const FileName = "toolchain.json"

// Store keeps the Record in a file.
type Store struct {
	// Path is the toolchain.json file.
	Path string
}

// NewStore keeps the record in toolchain.json under configDir's bench-daemon
// folder, next to the daemon's other config.
func NewStore(configDir string) Store {
	return Store{Path: filepath.Join(configDir, "bench-daemon", FileName)}
}

// Load reads the record, or answers ErrNotRecorded when there is none.
func (s Store) Load() (Record, error) {
	content, err := os.ReadFile(s.Path)
	if errors.Is(err, os.ErrNotExist) {
		return Record{}, ErrNotRecorded
	}
	if err != nil {
		return Record{}, fmt.Errorf("read %s: %w", s.Path, err)
	}
	var record Record
	if err := json.Unmarshal(content, &record); err != nil {
		return Record{}, fmt.Errorf("read %s: %w", s.Path, err)
	}
	return record, nil
}

// Save replaces the record.
func (s Store) Save(record Record) error {
	content, err := json.MarshalIndent(record, "", "  ")
	if err != nil {
		return fmt.Errorf("encode the toolchain record: %w", err)
	}
	return atomicfile.Write(s.Path, append(content, '\n'), 0o644)
}

// Checker answers whether the bench can run tasks by rechecking the recorded
// tools. A task supervisor asks it before it asks Dash for work.
type Checker struct {
	Store  Store
	Runner Runner
}

// Status loads the record and rechecks it. A bench with no record is not
// ready, and the reason says to run install.
func (c Checker) Status(ctx context.Context) Status {
	record, err := c.Store.Load()
	if errors.Is(err, ErrNotRecorded) {
		return Status{Reason: "The toolchain has not been checked: run bench-daemon install"}
	}
	if err != nil {
		return Status{Reason: err.Error()}
	}
	return Recheck(ctx, c.Runner, record)
}

// Read is Status in the shape of bench.info's tasks field.
func (c Checker) Read(ctx context.Context) *standards.BenchInfoV1PayloadTasks {
	status := c.Status(ctx)
	tasks := &standards.BenchInfoV1PayloadTasks{Ready: status.Ready}
	if status.Reason != "" {
		reason := truncateRunes(status.Reason, maxReasonRunes)
		tasks.Reason = &reason
	}
	record := status.Record
	if record.Node.Path != "" {
		tasks.Node = &standards.BenchInfoV1PayloadTasksNode{Path: record.Node.Path, Version: record.Node.Version}
	}
	if record.Claude.Path != "" {
		tasks.Claude = &standards.BenchInfoV1PayloadTasksClaude{Path: record.Claude.Path, Version: record.Claude.Version}
	}
	if record.Git.Path != "" {
		tasks.Git = &standards.BenchInfoV1PayloadTasksGit{Path: record.Git.Path, Version: record.Git.Version}
	}
	return tasks
}

func truncateRunes(text string, limit int) string {
	runes := []rune(text)
	if len(runes) <= limit {
		return text
	}
	return string(runes[:limit])
}
