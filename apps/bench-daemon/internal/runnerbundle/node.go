package runnerbundle

import (
	"context"
	"errors"
	"fmt"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

// ErrNoNode means the toolchain record has no Node to run a task with.
var ErrNoNode = errors.New("the toolchain record has no node")

// NodeLocator finds the Node that runs the runner.
type NodeLocator interface {
	// NodePath answers the absolute path of the bench's Node.
	NodePath(ctx context.Context) (string, error)
}

// RecordedNode finds Node where the install's toolchain check recorded it.
type RecordedNode struct {
	Store toolchain.Store
}

// NodePath reads the toolchain record and answers its Node, or ErrNoNode when
// the bench chose not to run tasks or the record holds no Node.
func (n RecordedNode) NodePath(_ context.Context) (string, error) {
	record, err := n.Store.Load()
	if err != nil {
		return "", fmt.Errorf("find node: %w", err)
	}
	if !record.Tasks || record.Node.Path == "" {
		return "", ErrNoNode
	}
	return record.Node.Path, nil
}
