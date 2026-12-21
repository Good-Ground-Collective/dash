package tasks

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"slices"
	"sync"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
)

// LedgerEntry is one folder the daemon made for a task: its path and, for a
// worktree, the clone it was added to.
type LedgerEntry struct {
	TaskID string `json:"taskId"`
	Dir    string `json:"dir"`
	Clone  string `json:"clone,omitempty"`
}

// Ledger keeps the folders made for tasks in a file, so a daemon that was
// killed can remove them when it starts again.
type Ledger struct {
	// Path is the ledger file.
	Path string

	mu sync.Mutex
}

type ledgerFile struct {
	Entries []LedgerEntry `json:"entries"`
}

// Entries are the folders the ledger holds, oldest first. A missing file holds
// none.
func (l *Ledger) Entries() ([]LedgerEntry, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.read()
}

// Add records a folder, replacing any earlier entry for the task.
func (l *Ledger) Add(entry LedgerEntry) error {
	l.mu.Lock()
	defer l.mu.Unlock()

	entries, err := l.read()
	if err != nil {
		return err
	}
	entries = slices.DeleteFunc(entries, func(held LedgerEntry) bool { return held.TaskID == entry.TaskID })
	return l.write(append(entries, entry))
}

// Remove drops the task's entry. A task with none is not an error.
func (l *Ledger) Remove(taskID string) error {
	l.mu.Lock()
	defer l.mu.Unlock()

	entries, err := l.read()
	if err != nil {
		return err
	}
	kept := slices.DeleteFunc(slices.Clone(entries), func(held LedgerEntry) bool { return held.TaskID == taskID })
	if len(kept) == len(entries) {
		return nil
	}
	return l.write(kept)
}

func (l *Ledger) read() ([]LedgerEntry, error) {
	content, err := os.ReadFile(l.Path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read the task ledger: %w", err)
	}

	var stored ledgerFile
	if err := json.Unmarshal(content, &stored); err != nil {
		return nil, fmt.Errorf("read the task ledger %s: %w", l.Path, err)
	}
	return stored.Entries, nil
}

func (l *Ledger) write(entries []LedgerEntry) error {
	content, err := json.MarshalIndent(ledgerFile{Entries: entries}, "", "  ")
	if err != nil {
		return fmt.Errorf("encode the task ledger: %w", err)
	}
	if err := atomicfile.Write(l.Path, append(content, '\n'), 0o600); err != nil {
		return fmt.Errorf("write the task ledger: %w", err)
	}
	return nil
}
