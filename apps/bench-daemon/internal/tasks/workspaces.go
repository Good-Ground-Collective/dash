package tasks

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"os"
	"sync"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// ErrNoClone means a linked task's repository has no clone on this bench.
var ErrNoClone = errors.New("no clone of the repository on this bench")

// Workspaces gives each task a folder to work in.
type Workspaces interface {
	// Prepare makes the folder for a task. A chat that was claimed before
	// gets the folder its earlier runner worked in, when it still exists. It
	// returns ErrNoClone when the task needs a clone the bench lacks.
	Prepare(ctx context.Context, task standards.TaskAssignedV1) (dir string, err error)
	// Release cleans up the task's folder. A folder it could not clean up is
	// an error.
	Release(ctx context.Context, taskID string) error
	// Started records the runner now working in the task's folder, so a later
	// run of the daemon can stop it if this one dies first.
	Started(ctx context.Context, taskID string, runner RunnerProcess) error
	// Remember records a chat's session, so a later run of the daemon can resume
	// it. A task with no folder is not an error.
	Remember(ctx context.Context, taskID string, session Session) error
	// Sessions answers the entries of the chats whose folders are kept for a
	// resume, whether or not a runner was working in them.
	Sessions(ctx context.Context) ([]LedgerEntry, error)
	// ReleaseAll cleans up every folder an earlier run of the daemon left,
	// stopping the runners it left working in them first, except the folders of
	// chats, which are kept and marked resumable. A folder it could not clean up
	// is an error, and stays remembered.
	ReleaseAll(ctx context.Context) error
}

// TempWorkspaces gives each task an empty folder under Root and removes it on
// Release. It clones nothing, so a task linked to a repository runs without
// its code. It remembers folders only for as long as it lives.
type TempWorkspaces struct {
	Root string

	mu      sync.Mutex
	entries map[string]LedgerEntry
}

// Prepare makes an empty folder for the task under Root, or answers the folder
// of a chat it is resuming.
func (w *TempWorkspaces) Prepare(_ context.Context, task standards.TaskAssignedV1) (string, error) {
	taskID := task.Payload.TaskID

	w.mu.Lock()
	defer w.mu.Unlock()
	if held, ok := w.entries[taskID]; ok && held.isChat() && exists(held.Dir) {
		return held.Dir, nil
	}

	dir, err := os.MkdirTemp(w.Root, "task-*")
	if err != nil {
		return "", fmt.Errorf("make the folder for task %s: %w", taskID, err)
	}
	if w.entries == nil {
		w.entries = map[string]LedgerEntry{}
	}
	w.entries[taskID] = newEntry(task, dir, "")
	return dir, nil
}

// Release removes the task's folder, wrapping a failure with the task id.
func (w *TempWorkspaces) Release(_ context.Context, taskID string) error {
	w.mu.Lock()
	entry := w.entries[taskID]
	delete(w.entries, taskID)
	w.mu.Unlock()

	if entry.Dir == "" {
		return nil
	}
	if err := os.RemoveAll(entry.Dir); err != nil {
		return fmt.Errorf("remove the folder for task %s: %w", taskID, err)
	}
	return nil
}

// Started does nothing: the folders are not remembered across runs of the
// daemon, so there is nothing for a later run to stop.
func (w *TempWorkspaces) Started(context.Context, string, RunnerProcess) error { return nil }

// Remember records the chat's session while this TempWorkspaces lives.
func (w *TempWorkspaces) Remember(_ context.Context, taskID string, session Session) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	entry, ok := w.entries[taskID]
	if !ok {
		return nil
	}
	entry.ClaimID = cmp.Or(session.ClaimID, entry.ClaimID)
	entry.SessionID = cmp.Or(session.SessionID, entry.SessionID)
	entry.State = cmp.Or(session.State, entry.State)
	if !session.At.IsZero() {
		entry.UpdatedAt = session.At.UTC()
	}
	entry.CostUSD = max(entry.CostUSD, session.CostUSD)
	entry.Turns = max(entry.Turns, session.Turns)
	entry.Seq = max(entry.Seq, session.Seq)
	w.entries[taskID] = entry
	return nil
}

// Sessions answers the entries of the chats Prepare made that Release has not.
func (w *TempWorkspaces) Sessions(context.Context) ([]LedgerEntry, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	var chats []LedgerEntry
	for _, entry := range w.entries {
		if entry.isChat() {
			chats = append(chats, entry)
		}
	}
	return chats, nil
}

// ReleaseAll removes every folder Prepare made that Release has not, except
// the folders of chats.
func (w *TempWorkspaces) ReleaseAll(context.Context) error {
	w.mu.Lock()
	var gone []LedgerEntry
	for taskID, entry := range w.entries {
		if entry.isChat() {
			entry.State = sessionResumable
			w.entries[taskID] = entry
			continue
		}
		gone = append(gone, entry)
		delete(w.entries, taskID)
	}
	w.mu.Unlock()

	var failures []error
	for _, entry := range gone {
		if err := os.RemoveAll(entry.Dir); err != nil {
			failures = append(failures, fmt.Errorf("remove the folder for task %s: %w", entry.TaskID, err))
		}
	}
	return errors.Join(failures...)
}

// newEntry is the ledger entry of a task's new folder. A chat's records the
// claim it is held under.
func newEntry(task standards.TaskAssignedV1, dir, clone string) LedgerEntry {
	entry := LedgerEntry{TaskID: task.Payload.TaskID, Dir: dir, Clone: clone}
	if task.Payload.Kind == chatKind {
		entry.Kind = chatKind
		entry.ClaimID = task.Payload.ClaimID
		entry.State = sessionRunning
	}
	return entry
}
