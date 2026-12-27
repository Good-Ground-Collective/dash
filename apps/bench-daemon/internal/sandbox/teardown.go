package sandbox

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

const conflictRetry = 100 * time.Millisecond

// Remove takes away every container and network carrying the task's labels,
// containers first, and then the record of them. Nothing is removed for its
// name alone. It is safe to call twice and at once, and keeps the record when
// something could not be removed.
func (b *Builder) Remove(ctx context.Context, taskID string) error {
	ctx, cancel := context.WithTimeout(ctx, b.cleanupLimit())
	defer cancel()

	if err := b.removeContainers(ctx, taskID); err != nil {
		return fmt.Errorf("remove the containers of task %s: %w", taskID, err)
	}
	if err := b.removeNetworks(ctx, taskID); err != nil {
		return fmt.Errorf("remove the network of task %s: %w", taskID, err)
	}
	if err := b.Records.ForgetStack(taskID); err != nil {
		return fmt.Errorf("forget the stack of task %s: %w", taskID, err)
	}
	return nil
}

func (b *Builder) removeContainers(ctx context.Context, taskID string) error {
	containers, err := b.Engine.ListContainers(ctx, ownedLabels(taskID))
	if err != nil {
		return err
	}
	var failures []error
	for _, container := range containers {
		failures = append(failures, gone(ctx, func() error { return b.Engine.RemoveContainer(ctx, container.ID) }))
	}
	return errors.Join(failures...)
}

func (b *Builder) removeNetworks(ctx context.Context, taskID string) error {
	networks, err := b.Engine.ListNetworks(ctx, ownedLabels(taskID))
	if err != nil {
		return err
	}
	var failures []error
	for _, network := range networks {
		failures = append(failures, gone(ctx, func() error { return b.Engine.RemoveNetwork(ctx, network.ID) }))
	}
	return errors.Join(failures...)
}

// gone calls remove until the object is gone, waiting out a removal already in
// progress.
func gone(ctx context.Context, remove func() error) error {
	for {
		err := remove()
		switch {
		case err == nil || errors.Is(err, docker.ErrNotFound):
			return nil
		case !errors.Is(err, docker.ErrConflict):
			return err
		}
		if waitErr := pause(ctx, conflictRetry); waitErr != nil {
			return errors.Join(err, waitErr)
		}
	}
}

func pause(ctx context.Context, d time.Duration) error {
	timer := time.NewTimer(d)
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}
