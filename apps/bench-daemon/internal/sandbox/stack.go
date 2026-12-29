package sandbox

import (
	"context"
	"strings"
	"sync"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// Stack is one task's network and the services on it.
type Stack struct {
	// Network is the task's network.
	Network string
	// Image is the ID of the image the task runs in.
	Image string
	// KeptImage says Image is that of an earlier run of the task, taken in
	// place of building the Dockerfile.
	KeptImage bool
	// Default are the services the stack file started with the stack, and
	// Optional those it lets the task add, both as read when the stack was
	// built.
	Default  []standards.StackService
	Optional []standards.StackService

	// repository is the task's owner/name in lower case, and store the package
	// store volume its tasks share. Both are empty for a task with none.
	repository string
	store      string

	builder *Builder
	hold    *holdSet
	taskID  string
	claimID string
	limits  docker.Limits
	// isolated says each namespace of the stack has the network block, and
	// namespace is the ID of the holder of the runner's, empty without one.
	isolated  bool
	namespace string

	mu       sync.Mutex
	removing bool
	services map[string]*serviceState
	// starting cancels each service being started, and working counts them, so
	// that Remove can stop them and wait.
	starting map[int]context.CancelFunc
	started  int
	working  sync.WaitGroup
}

func (b *Builder) newStack(request Request, image string, limits docker.Limits) *Stack {
	return &Stack{
		Network: networkName(request.TaskID), Image: image,
		builder: b, taskID: request.TaskID, claimID: request.ClaimID, limits: limits,
		isolated:   request.Boxed && !request.LocalNetwork,
		repository: strings.ToLower(request.Repository),
		store:      b.storeVolume(request.Repository),
	}
}

// begin takes on the start of a service, under a context Remove cancels, and
// answers the function that ends it.
func (s *Stack) begin(ctx context.Context) (context.Context, func(), error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.removing {
		return nil, nil, ErrRemoving
	}

	ctx, cancel := context.WithCancel(ctx)
	if s.starting == nil {
		s.starting = map[int]context.CancelFunc{}
	}
	s.started++
	number := s.started
	s.starting[number] = cancel
	s.working.Add(1)

	return ctx, func() {
		s.mu.Lock()
		delete(s.starting, number)
		s.mu.Unlock()
		cancel()
		s.working.Done()
	}, nil
}

func (s *Stack) isRemoving() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.removing
}

// Remove stops the services being started and removes the stack's containers
// and network. No service is created once it has been called.
func (s *Stack) Remove(ctx context.Context) error {
	s.mu.Lock()
	s.removing = true
	for _, cancel := range s.starting {
		cancel()
	}
	s.mu.Unlock()

	s.working.Wait()
	s.builder.noteUsed(s.Image, s.store)
	err := s.builder.Remove(ctx, s.taskID)
	s.hold.release()
	return err
}
