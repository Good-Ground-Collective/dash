// Package docker talks to the container engine on this machine, OrbStack,
// Docker Desktop or Docker Engine, over its unix socket. It sends no registry
// credential, so it pulls public images only.
package docker

import (
	"context"
)

// Engine is what a task's containers need of a container engine, so that a fake
// can stand in for Client. Client's methods document each call.
type Engine interface {
	Ping(ctx context.Context) error
	Version(ctx context.Context) (Version, error)
	Info(ctx context.Context) (Info, error)

	InspectImage(ctx context.Context, ref string) (Image, error)
	ImageHistory(ctx context.Context, ref string) ([]int64, error)
	PullImage(ctx context.Context, ref string, progress func(Progress)) error
	RemoveImage(ctx context.Context, ref string) error
	BuildImage(ctx context.Context, options BuildOptions) (string, error)
	PruneImages(ctx context.Context, labels map[string]string) (int64, error)
	PruneBuildCache(ctx context.Context, limits CacheLimits) (int64, error)
	DiskUsage(ctx context.Context, kinds ...DiskKind) (DiskUsage, error)

	CreateNetwork(ctx context.Context, spec NetworkSpec) (string, error)
	RemoveNetwork(ctx context.Context, network string) error
	ListNetworks(ctx context.Context, labels map[string]string) ([]Network, error)
	NetworkSubnets(ctx context.Context, network string) ([]Subnet, error)

	CreateVolume(ctx context.Context, spec VolumeSpec) error
	RemoveVolume(ctx context.Context, name string) error

	CreateContainer(ctx context.Context, spec ContainerSpec) (Created, error)
	StartContainer(ctx context.Context, container string) error
	AttachContainer(ctx context.Context, container string) (Stream, error)
	WaitContainer(ctx context.Context, container string) (int, error)
	KillContainer(ctx context.Context, container string) error
	InspectContainer(ctx context.Context, container string) (Container, error)
	RemoveContainer(ctx context.Context, container string) error
	ListContainers(ctx context.Context, labels map[string]string) ([]ContainerSummary, error)
}

var _ Engine = (*Client)(nil)
