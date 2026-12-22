package runnerbundle

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

// ErrNoNode means the toolchain record has no Node to run a task with.
var ErrNoNode = errors.New("the toolchain record has no node")

// RecordedNode finds Node where the install's toolchain check recorded it.
type RecordedNode struct {
	Store toolchain.Store

	// Locate finds node on the PATH when the toolchain record is missing or
	// names no node, as the task environment does. Nil means no fallback.
	Locate func(program string) (string, error)
}

// NodePath reads the toolchain record and answers its Node, or ErrNoNode when
// the bench chose not to run tasks. Without a recorded Node it answers what
// Locate finds, when Locate is set, and otherwise the record's error or
// ErrNoNode.
func (n RecordedNode) NodePath(_ context.Context) (string, error) {
	record, err := n.Store.Load()
	switch {
	case errors.Is(err, toolchain.ErrNotRecorded) && n.Locate != nil:
		return n.locate()
	case err != nil:
		return "", fmt.Errorf("find node: %w", err)
	case !record.Tasks:
		return "", ErrNoNode
	case record.Node.Path == "" && n.Locate != nil:
		return n.locate()
	case record.Node.Path == "":
		return "", ErrNoNode
	}
	return record.Node.Path, nil
}

func (n RecordedNode) locate() (string, error) {
	found, err := n.Locate("node")
	if err != nil {
		return "", fmt.Errorf("node is missing: %w", err)
	}
	absolute, err := filepath.Abs(found)
	if err != nil {
		return "", fmt.Errorf("node is missing: %w", err)
	}
	return absolute, nil
}
