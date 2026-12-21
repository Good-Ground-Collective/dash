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
	// Release cleans up the task's folder.
	Release(taskID string)
}

// TempWorkspaces gives each task an empty folder under Root, or under the
// system's temporary folder when Root is empty.
type TempWorkspaces struct {
	// Root is the folder the task folders are made in.
	Root string

	mu   sync.Mutex
	dirs map[string]string
}

// Prepare makes an empty folder for the task.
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

// Release removes the task's folder.
func (w *TempWorkspaces) Release(taskID string) {
	w.mu.Lock()
	dir := w.dirs[taskID]
	delete(w.dirs, taskID)
	w.mu.Unlock()

	if dir != "" {
		_ = os.RemoveAll(dir)
	}
}
