package toolchain

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
)

// ErrNotRecorded means no install has recorded a toolchain on this bench.
var ErrNotRecorded = errors.New("no toolchain has been recorded")

// FileName is the toolchain record's name in the daemon's config folder.
const FileName = "toolchain.json"

// Store keeps the Record in a file.
type Store struct {
	// Path is in the config folder of the account the daemon runs as.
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

// Save replaces the record atomically through atomicfile, so a daemon reading
// it never sees half a file.
func (s Store) Save(record Record) error {
	content, err := json.MarshalIndent(record, "", "  ")
	if err != nil {
		return fmt.Errorf("encode the toolchain record: %w", err)
	}
	return atomicfile.Write(s.Path, append(content, '\n'), 0o644)
}
