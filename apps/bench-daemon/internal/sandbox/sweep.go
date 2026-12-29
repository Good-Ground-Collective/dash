package sandbox

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

var errNoBenchValue = errors.New("the bench's value cannot be read, so what an earlier run left cannot be told from another bench's")

// Sweep removes the containers, and then the networks, that an earlier run of
// this bench's daemon made. Only what carries the bench's value is touched, a
// container only under the name it was made with, and nothing this run made.
// It is bounded by ctx. While the bench's value cannot be had it removes nothing
// and fails, so that it is tried again; a builder that marks nothing has nothing
// to sweep.
func (b *Builder) Sweep(ctx context.Context) error {
	if b.Bench == nil {
		return nil
	}
	bench := b.bench()
	if bench == "" {
		return errNoBenchValue
	}
	mine := map[string]string{LabelBench: bench}

	containers, err := b.Engine.ListContainers(ctx, mine)
	if err != nil {
		return fmt.Errorf("list the containers an earlier run left: %w", err)
	}
	var failures []error
	for _, container := range containers {
		if !b.leftBehind(container.Labels, bench) || !namedAsMade(container) {
			continue
		}
		failures = append(failures, gone(ctx, container.Labels[LabelContainer], func() error { return b.Engine.RemoveContainer(ctx, container.ID) }))
	}

	if timeUsedUp(ctx) {
		return errors.Join(append(failures, fmt.Errorf("list the networks an earlier run left: %w", errNotAsked))...)
	}
	networks, err := b.Engine.ListNetworks(ctx, mine)
	if err != nil {
		return errors.Join(append(failures, fmt.Errorf("list the networks an earlier run left: %w", err))...)
	}
	for _, network := range networks {
		if b.leftBehind(network.Labels, bench) {
			failures = append(failures, gone(ctx, network.Name, func() error { return b.Engine.RemoveNetwork(ctx, network.ID) }))
		}
	}
	return errors.Join(failures...)
}

// leftBehind checks the labels again, so that an engine that ignored the filter
// widens nothing.
func (b *Builder) leftBehind(labels map[string]string, bench string) bool {
	return labels[LabelBench] == bench && labels[LabelLife] != b.life()
}

// namedAsMade says whether the container still has the name it was made with,
// which one that inherited another's labels does not.
func namedAsMade(container docker.ContainerSummary) bool {
	made := container.Labels[LabelContainer]
	return made != "" && slices.Contains(container.Names, made)
}
