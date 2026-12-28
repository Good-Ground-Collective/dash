package tasks

import (
	"fmt"
	"slices"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

var _ sandbox.Recorder = (*GitWorkspaces)(nil)

// RecordNetwork writes the network the task's stack is about to create in its
// ledger entry.
func (g *GitWorkspaces) RecordNetwork(taskID, network string) error {
	return g.record(taskID, func(entry *LedgerEntry) { entry.Network = network })
}

// RecordContainer writes a container the task's stack is about to create in its
// ledger entry.
func (g *GitWorkspaces) RecordContainer(taskID, container string) error {
	return g.record(taskID, func(entry *LedgerEntry) {
		if !slices.Contains(entry.Containers, container) {
			entry.Containers = append(entry.Containers, container)
		}
	})
}

// RecordImage writes the image the task's stack is about to build in its ledger
// entry.
func (g *GitWorkspaces) RecordImage(taskID, image string) error {
	return g.record(taskID, func(entry *LedgerEntry) { entry.Image = image })
}

// RecordRunImage writes the ID of the image the task's stack runs in in its
// ledger entry.
func (g *GitWorkspaces) RecordRunImage(taskID, imageID string) error {
	return g.record(taskID, func(entry *LedgerEntry) { entry.RanImage = imageID })
}

// ForgetStack drops the network and containers from the task's ledger entry. A
// task with no entry is not an error.
func (g *GitWorkspaces) ForgetStack(taskID string) error {
	_, err := g.ledger.Change(taskID, func(entry *LedgerEntry) { entry.Network, entry.Containers = "", nil })
	return err
}

func (g *GitWorkspaces) record(taskID string, change func(*LedgerEntry)) error {
	held, err := g.ledger.Change(taskID, change)
	if err == nil && !held {
		err = fmt.Errorf("the ledger holds no entry for task %s", taskID)
	}
	return err
}

// forget drops the entry of a task whose folder is gone, unless its stack is
// not, which the entry is then the record of.
func (g *GitWorkspaces) forget(taskID string) error {
	entries, err := g.ledger.Entries()
	if err != nil {
		return err
	}
	if slices.ContainsFunc(entries, func(entry LedgerEntry) bool { return entry.TaskID == taskID && entry.hasStack() }) {
		return fmt.Errorf("the folder of task %s is gone, but its stack is not, so it stays in the ledger", taskID)
	}
	return g.ledger.Remove(taskID)
}

// Stacked answers the tasks whose ledger entry names a network or containers.
func (g *GitWorkspaces) Stacked() ([]string, error) {
	entries, err := g.ledger.Entries()
	if err != nil {
		return nil, err
	}
	var tasks []string
	for _, entry := range entries {
		if entry.hasStack() {
			tasks = append(tasks, entry.TaskID)
		}
	}
	return tasks, nil
}
