package tasks

import (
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
	// Prepare makes the folder for a task. It returns ErrNoClone when the task
	// needs a clone the bench lacks.
	Prepare(ctx context.Context, task standards.TaskAssignedV1) (dir string, err error)
	// Release cleans up the task's folder. A folder it could not clean up is
	// an error.
	Release(ctx context.Context, taskID string) error
	// Started records the runner now working in the task's folder, so a later
	// run of the daemon can stop it if this one dies first.
	Started(ctx context.Context, taskID string, runner RunnerProcess) error
	// ReleaseAll cleans up every folder an earlier run of the daemon left,
	// stopping the runners it left working in them first. A folder it could not
	// clean up is an error, and stays remembered.
	ReleaseAll(ctx context.Context) error
}

// TempWorkspaces gives each task an empty folder under Root and removes it on
// Release. It clones nothing, so a task linked to a repository runs without
// its code.
type TempWorkspaces struct {
	Root string

	mu   sync.Mutex
	dirs map[string]string
}

// Prepare makes an empty folder for the task under Root.
func (w *TempWorkspaces) Prepare(_ context.Context, task standards.TaskAssignedV1) (string, error) {
	dir, err := os.MkdirTemp(w.Root, "task-*")
	if err != nil {
		return "", fmt.Errorf("make the folder for task %s: %w", task.Payload.TaskID, err)
	}

	w.mu.Lock()
	defer w.mu.Unlock()
	if w.dirs == nil {
		w.dirs = map[string]string{}
	}
	w.dirs[task.Payload.TaskID] = dir
	return dir, nil
}

// Release removes the task's folder, wrapping a failure with the task id.
func (w *TempWorkspaces) Release(_ context.Context, taskID string) error {
	w.mu.Lock()
	dir := w.dirs[taskID]
	delete(w.dirs, taskID)
	w.mu.Unlock()

	if dir == "" {
		return nil
	}
	if err := os.RemoveAll(dir); err != nil {
		return fmt.Errorf("remove the folder for task %s: %w", taskID, err)
	}
	return nil
}

// Started does nothing: the folders are not remembered across runs of the
// daemon, so there is nothing for a later run to stop.
func (w *TempWorkspaces) Started(context.Context, string, RunnerProcess) error { return nil }

// ReleaseAll removes every folder Prepare made that Release has not.
func (w *TempWorkspaces) ReleaseAll(context.Context) error {
	w.mu.Lock()
	dirs := w.dirs
	w.dirs = nil
	w.mu.Unlock()

	var failures []error
	for taskID, dir := range dirs {
		if err := os.RemoveAll(dir); err != nil {
			failures = append(failures, fmt.Errorf("remove the folder for task %s: %w", taskID, err))
		}
	}
	return errors.Join(failures...)
}
