package sandbox

import (
	"context"
	"errors"
	"fmt"
	"net/netip"
	"sync"
	"sync/atomic"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	defaultBuildLimit  = 20 * time.Minute
	defaultHealthLimit = 5 * time.Minute
	defaultHealthPoll  = 500 * time.Millisecond
	defaultCleanup     = time.Minute
)

// Builder builds the stacks of tasks on one engine.
type Builder struct {
	Engine  docker.Engine
	Records Recorder

	// Bench answers the value that marks what this bench creates as its own, or
	// nothing when it cannot be had, which marks and sweeps nothing. Nil means
	// nothing.
	Bench func() string
	// HistoryPath is the file that keeps what the daemon pulled and when what
	// it keeps was last used. Empty keeps none.
	HistoryPath string
	// DiskLimits answers what the bench may keep on disk, asked for each
	// clean-up.
	DiskLimits func() (DiskLimits, error)

	// Caps answers the bench's caps, asked for each stack.
	Caps func() (Caps, error)

	// Version is the daemon's, which picks the base image.
	Version string
	// DevelopmentImage is the base image of a daemon that is not a release.
	DevelopmentImage string

	// BuildLimit bounds the build of one image. Zero means 20 minutes.
	BuildLimit time.Duration
	// HealthLimit bounds the wait for one service. Zero means 5 minutes.
	HealthLimit time.Duration
	// HealthPoll is the time between looks at a service being waited for. Zero
	// means half a second.
	HealthPoll time.Duration
	// CleanupLimit bounds the removal of a stack. Zero means one minute.
	CleanupLimit time.Duration
	// HelperLimit bounds each step of putting a network block in. Zero means
	// one minute.
	HelperLimit time.Duration
	// HostAddresses answers the addresses of this machine's interfaces, which
	// no box may reach. Nil reads them.
	HostAddresses func() ([]netip.Addr, error)
	// Folders are those tasks mount folders from, which CheckFolders tests.
	// With none, nothing is tested.
	Folders []SharedFolder
	// TestLimit bounds one test of Folders. Zero means 1 minute.
	TestLimit time.Duration
	// VerdictPath is the file that keeps what the last test of Folders found,
	// for RecordedFolders. Empty keeps none.
	VerdictPath string
	// Clock tells how old a remembered test of Folders is. Nil means time.Now.
	Clock func() time.Time

	folders folderTest
	// fetchFailed says the last EnsureBase did not get the base image.
	fetchFailed atomic.Bool

	builds  tagLocks
	holds   holds
	history historyFile

	named    sync.Once
	lifeName string
}

// Request is the task a stack is built for.
type Request struct {
	TaskID  string
	ClaimID string
	// Repository is the task's owner/name, or empty, when Dir is not looked at.
	Repository string
	// Dir is the task's folder, the clone of its repository.
	Dir string
	// ReusedFolder says an agent has worked in Dir before, so what is built
	// from it is not shared with other tasks.
	ReusedFolder bool
	// EarlierImage is the ID of the image an earlier run of the task had, as
	// the daemon's own records name it, or empty.
	EarlierImage string
	// Boxed says the task's runner runs in a container on the stack. Such a
	// stack is cut off from this machine and the local network, the runner and
	// every service, unless LocalNetwork says the task may reach them.
	Boxed        bool
	LocalNetwork bool
}

// offline says nothing from the folder may run with the ordinary network while
// the stack is made: an agent in a box, which is cut off, has worked in it.
func (r Request) offline() bool { return r.Boxed && !r.LocalNetwork && r.ReusedFolder }

// Build makes the task's stack: its image, its network and its default
// services, each healthy. What an earlier run of the task left is removed
// first, and a build that fails or is cancelled removes what it made.
func (b *Builder) Build(ctx context.Context, request Request) (*Stack, error) {
	if err := b.Remove(ctx, request.TaskID); err != nil {
		return nil, fmt.Errorf("remove what an earlier run of the task left: %w", err)
	}

	hold := b.holds.newSet()
	stack, err := b.build(ctx, request, hold)
	if err != nil {
		hold.release()
		return nil, errors.Join(err, b.Remove(context.WithoutCancel(ctx), request.TaskID))
	}
	return stack, nil
}

// build holds in hold what it picks, so that a clean-up leaves it.
func (b *Builder) build(ctx context.Context, request Request, hold *holdSet) (*Stack, error) {
	file, err := readStackFile(request)
	if err != nil {
		return nil, err
	}
	caps, err := b.Caps()
	if err != nil {
		return nil, fmt.Errorf("read the bench's caps: %w", err)
	}
	limits, err := caps.limits(ctx, b.Engine)
	if err != nil {
		return nil, err
	}

	image, kept, err := b.stackImage(ctx, request, file, hold)
	if err != nil {
		return nil, err
	}
	if err := hold.take(ctx, image.ID); err != nil {
		return nil, err
	}
	stack := b.newStack(request, image.ID, limits)
	stack.hold = hold
	b.noteUsed(image.ID, stack.store)
	stack.KeptImage = kept
	if file.Services != nil {
		stack.Default, stack.Optional = file.Services.Default, file.Services.Optional
	}

	if err := b.createNetwork(ctx, request, stack.Network); err != nil {
		return nil, err
	}
	if request.Boxed {
		if err := stack.prepareRunner(ctx); err != nil {
			return nil, err
		}
	}
	if err := stack.startDefaults(ctx, file.Services); err != nil {
		return nil, err
	}
	if request.Boxed {
		if err := b.Records.RecordRunImage(request.TaskID, image.ID); err != nil {
			return nil, fmt.Errorf("record the image of the task: %w", err)
		}
	}
	return stack, nil
}

func (b *Builder) createNetwork(ctx context.Context, request Request, network string) error {
	if err := b.Records.RecordNetwork(request.TaskID, network); err != nil {
		return fmt.Errorf("record the task network: %w", err)
	}
	spec := docker.NetworkSpec{Name: network, Labels: b.runningLabels(request.TaskID, request.ClaimID)}
	if _, err := b.Engine.CreateNetwork(context.WithoutCancel(ctx), spec); err != nil {
		return fmt.Errorf("create the task network: %w", err)
	}
	return ctx.Err()
}

func (s *Stack) startDefaults(ctx context.Context, services *standards.StackServices) error {
	if services == nil {
		return nil
	}
	for _, service := range services.Default {
		if err := s.StartService(ctx, service); err != nil {
			return err
		}
	}
	return nil
}

// Release removes a stack Build answered.
func (b *Builder) Release(ctx context.Context, stack *Stack) error {
	return stack.Remove(ctx)
}

func (b *Builder) buildLimit() time.Duration {
	if b.BuildLimit > 0 {
		return b.BuildLimit
	}
	return defaultBuildLimit
}

func (b *Builder) healthLimit() time.Duration {
	if b.HealthLimit > 0 {
		return b.HealthLimit
	}
	return defaultHealthLimit
}

func (b *Builder) healthPoll() time.Duration {
	if b.HealthPoll > 0 {
		return b.HealthPoll
	}
	return defaultHealthPoll
}

func (b *Builder) helperLimit() time.Duration {
	if b.HelperLimit > 0 {
		return b.HelperLimit
	}
	return defaultHelperLimit
}

func (b *Builder) hostAddresses() ([]netip.Addr, error) {
	if b.HostAddresses != nil {
		return b.HostAddresses()
	}
	return interfaceAddresses()
}

func (b *Builder) cleanupLimit() time.Duration {
	if b.CleanupLimit > 0 {
		return b.CleanupLimit
	}
	return defaultCleanup
}

// tagLocks lets one build at a time make each image tag.
type tagLocks struct {
	mu   sync.Mutex
	held map[string]chan struct{}
}

// lock waits for the tag, or for ctx to end, and answers the function that
// gives it up.
func (l *tagLocks) lock(ctx context.Context, tag string) (func(), error) {
	l.mu.Lock()
	if l.held == nil {
		l.held = map[string]chan struct{}{}
	}
	turn, ok := l.held[tag]
	if !ok {
		turn = make(chan struct{}, 1)
		l.held[tag] = turn
	}
	l.mu.Unlock()

	select {
	case turn <- struct{}{}:
		return func() { <-turn }, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}
