package sandbox

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

const conflictRetry = 100 * time.Millisecond

// Remove takes away every container and network carrying the task's labels,
// containers first, and then the record of them. Nothing is removed for its
// name alone, nothing marked as another bench's, and no container that is not
// named as the task's are, since one made from a built image has its labels.
// It is safe to call twice and at once. It fails and keeps the record when
// something of the task's is still there: what could not be removed, or what
// is named as the task's and marked for another bench, which may be one of
// this bench's from before its value was lost.
func (b *Builder) Remove(ctx context.Context, taskID string) error {
	ctx, cancel := context.WithTimeout(ctx, b.cleanupLimit())
	defer cancel()

	bench := b.bench()
	if err := b.removeContainers(ctx, taskID, bench); err != nil {
		return fmt.Errorf("remove the containers of task %s: %w", taskID, err)
	}
	if err := b.removeNetworks(ctx, taskID, bench); err != nil {
		return fmt.Errorf("remove the network of task %s: %w", taskID, err)
	}
	if err := b.Records.ForgetStack(taskID); err != nil {
		return fmt.Errorf("forget the stack of task %s: %w", taskID, err)
	}
	return nil
}

func (b *Builder) removeContainers(ctx context.Context, taskID, bench string) error {
	containers, err := b.Engine.ListContainers(ctx, ownedLabels(taskID))
	if err != nil {
		return err
	}
	var failures []error
	var others []string
	for _, container := range containers {
		name, named := nameAsTasks(container.Names, taskID)
		switch {
		case !named:
		case !mayRemove(container.Labels, bench):
			others = append(others, name)
		default:
			failures = append(failures, gone(ctx, func() error { return b.Engine.RemoveContainer(ctx, container.ID) }))
		}
	}
	return errors.Join(append(failures, leftAsAnothers("docker rm -f -v", others))...)
}

func (b *Builder) removeNetworks(ctx context.Context, taskID, bench string) error {
	networks, err := b.Engine.ListNetworks(ctx, ownedLabels(taskID))
	if err != nil {
		return err
	}
	var failures []error
	var others []string
	for _, network := range networks {
		switch {
		case mayRemove(network.Labels, bench):
			failures = append(failures, gone(ctx, func() error { return b.Engine.RemoveNetwork(ctx, network.ID) }))
		case network.Name == networkName(taskID):
			others = append(others, network.Name)
		}
	}
	return errors.Join(append(failures, leftAsAnothers("docker network rm", others))...)
}

// mayRemove says whether an object found by a task's labels is not another
// bench's than the one with the value bench. One marked for no bench was made
// before benches marked theirs.
func mayRemove(labels map[string]string, bench string) bool {
	owner := labels[LabelBench]
	return owner == "" || owner == bench
}

// leftAsAnothers tells the owner what was left for carrying another value and
// how to remove it, and is nil when nothing was.
func leftAsAnothers(command string, names []string) error {
	if len(names) == 0 {
		return nil
	}
	slices.Sort(names)
	all := strings.Join(names, " ")
	return fmt.Errorf("%s was left, and the task's folder and state with it, because it carries the value of another bench, or of a bench-id file this one no longer has: if it is this bench's, run `%s %s`", all, command, all)
}

// nameAsTasks answers the container's name that is one the task's containers
// are given, if it has such a name.
func nameAsTasks(names []string, taskID string) (string, bool) {
	at := slices.IndexFunc(names, func(name string) bool { return strings.Contains(name, networkName(taskID)+".") })
	if at < 0 {
		return "", false
	}
	return strings.TrimPrefix(names[at], "/"), true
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
