package sandbox

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	defaultInterval = 2 * time.Second
	defaultTimeout  = 5 * time.Second
	defaultRetries  = 30

	healthy   = "healthy"
	unhealthy = "unhealthy"
)

// serviceCapabilities are what a service keeps, to take ownership of its data
// and drop to its own user as the official database images do.
func serviceCapabilities() []string { return []string{"CHOWN", "SETUID", "SETGID"} }

// serviceState is one service of a stack. Holding turn is what starting it, or
// looking at its container, takes.
type serviceState struct {
	turn chan struct{}
	// container is the ID of the started service's container, or empty, and
	// holder that of the container keeping its network namespace, when it is
	// behind the block.
	container string
	holder    string
}

func (s *Stack) service(name string) *serviceState {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.services == nil {
		s.services = map[string]*serviceState{}
	}
	state, ok := s.services[name]
	if !ok {
		state = &serviceState{turn: make(chan struct{}, 1)}
		s.services[name] = state
	}
	return state
}

// StartService runs the service on the task's network, under its name, and
// returns once it is healthy. A service already started is left as it is, and
// one that fails is removed. It is safe to call while another call runs.
func (s *Stack) StartService(ctx context.Context, service standards.StackService) error {
	return s.whileStarting(ctx, service.Name, func(ctx context.Context, state *serviceState) error {
		if state.container != "" {
			return nil
		}
		return s.bringUp(ctx, state, service)
	})
}

// AddService is StartService for a task that asks for a service while it runs:
// one whose container still runs is ErrAlreadyRunning, and one whose container
// has stopped is removed and started again.
func (s *Stack) AddService(ctx context.Context, service standards.StackService) error {
	return s.whileStarting(ctx, service.Name, func(ctx context.Context, state *serviceState) error {
		if state.container != "" {
			running, err := s.stillRunning(ctx, service.Name, state.container)
			if err != nil {
				return err
			}
			if running {
				return ErrAlreadyRunning
			}
			if err := s.discard(context.WithoutCancel(ctx), []string{state.container, state.holder}); err != nil {
				return fmt.Errorf("remove the stopped container of service %s: %w", service.Name, err)
			}
			state.container, state.holder = "", ""
		}
		return s.bringUp(ctx, state, service)
	})
}

// ServiceRunning says whether the service of that name was started and its
// container still runs. It waits for a start of that service in progress.
func (s *Stack) ServiceRunning(ctx context.Context, name string) (running bool, err error) {
	err = s.inTurn(ctx, name, func(state *serviceState) error {
		if state.container == "" {
			return nil
		}
		running, err = s.stillRunning(ctx, name, state.container)
		return err
	})
	return running, err
}

// whileStarting runs start in the service's turn, under a context that Remove
// cancels and waits for.
func (s *Stack) whileStarting(ctx context.Context, name string, start func(context.Context, *serviceState) error) error {
	ctx, done, err := s.begin(ctx)
	if err != nil {
		return err
	}
	defer done()

	return s.inTurn(ctx, name, func(state *serviceState) error { return start(ctx, state) })
}

// inTurn runs do while no other call starts or looks at the service.
func (s *Stack) inTurn(ctx context.Context, name string, do func(*serviceState) error) error {
	state := s.service(name)
	select {
	case state.turn <- struct{}{}:
		defer func() { <-state.turn }()
	case <-ctx.Done():
		return ctx.Err()
	}
	return do(state)
}

// bringUp starts the service and waits until it is healthy, removing what it
// created when it does not get there.
func (s *Stack) bringUp(ctx context.Context, state *serviceState, service standards.StackService) error {
	started, err := s.startService(ctx, service)
	if err != nil {
		return errors.Join(err, s.discard(context.WithoutCancel(ctx), []string{started.service, started.holder, started.probe}))
	}
	state.container, state.holder = started.service, started.holder
	return nil
}

func (s *Stack) stillRunning(ctx context.Context, service, id string) (bool, error) {
	container, err := s.builder.Engine.InspectContainer(ctx, id)
	if errors.Is(err, docker.ErrNotFound) {
		return false, nil
	}
	if err != nil {
		return false, serviceFailure(service, "could not be looked at", err)
	}
	return container.Running, nil
}

// serviceContainers are the IDs of the containers made for one service, each
// empty when none was.
type serviceContainers struct {
	service, holder, probe string
}

// startService answers the containers it created. Behind the block, the
// service's namespace is made and blocked before its image runs, and the
// service's name is the holder's.
func (s *Stack) startService(ctx context.Context, service standards.StackService) (serviceContainers, error) {
	var made serviceContainers
	image, err := s.serviceImage(ctx, service)
	if err != nil {
		return made, err
	}

	spec := s.serviceSpec(service, image)
	if s.isolated {
		made.holder, err = s.isolate(ctx, serviceHolderName(s.taskID, service.Name), spec.Aliases)
		if err != nil {
			return made, err
		}
		spec.Namespace, spec.Aliases = made.holder, nil
	}
	made.service, err = s.run(ctx, service.Name, spec)
	if err != nil {
		return made, err
	}

	waiting, cancel := context.WithTimeout(ctx, s.builder.healthLimit())
	defer cancel()
	if service.HealthCheck != nil {
		err = s.awaitHealthCheck(waiting, service.Name, made.service)
	} else {
		made.probe, err = s.awaitPort(waiting, service, made.service)
	}

	switch {
	case ctx.Err() != nil:
		return made, ctx.Err()
	case errors.Is(waiting.Err(), context.DeadlineExceeded):
		return made, notHealthy(service.Name, "was not healthy in time")
	default:
		return made, err
	}
}

func (s *Stack) serviceImage(ctx context.Context, service standards.StackService) (string, error) {
	image, err := s.builder.namedImage(ctx, service.Image)
	if err != nil {
		return "", quietImageFailure("the image of service "+service.Name+" could not be pulled", err)
	}
	return image.ID, nil
}

func (s *Stack) serviceSpec(service standards.StackService, image string) docker.ContainerSpec {
	env := make([]string, 0, len(service.Env))
	for _, name := range slices.Sorted(maps.Keys(service.Env)) {
		env = append(env, name+"="+service.Env[name])
	}
	return docker.ContainerSpec{
		Name:    serviceContainerName(s.taskID, service.Name),
		Image:   image,
		Command: service.Command,
		Env:     env,
		Aliases: []string{service.Name},
		Health:  healthCheck(service.HealthCheck),
		CapAdd:  serviceCapabilities(),
	}
}

func healthCheck(check *standards.StackHealthCheck) *docker.HealthCheck {
	if check == nil {
		return nil
	}
	seconds := func(given int, unset time.Duration) time.Duration {
		if given == 0 {
			return unset
		}
		return time.Duration(given) * time.Second
	}
	retries := check.Retries
	if retries == 0 {
		retries = defaultRetries
	}
	return &docker.HealthCheck{
		Test:        append([]string{"CMD"}, check.Command...),
		Interval:    seconds(check.IntervalSeconds, defaultInterval),
		Timeout:     seconds(check.TimeoutSeconds, defaultTimeout),
		StartPeriod: seconds(check.StartPeriodSeconds, 0),
		Retries:     retries,
	}
}

// run records, creates and starts one container of the stack on its network,
// or in the namespace the spec names, capped and labelled, and answers its ID
// whenever it was created.
func (s *Stack) run(ctx context.Context, service string, spec docker.ContainerSpec) (string, error) {
	if spec.Namespace == "" {
		spec.Network = s.Network
	}
	id, err := s.create(ctx, spec)
	switch {
	case errors.Is(err, errLimitDiscarded):
		return id, &Error{Message: "the container engine discarded a resource limit, so service " + service + " was not started"}
	case errors.Is(err, errCreate):
		return id, serviceFailure(service, "could not be created", errors.Unwrap(err))
	case err != nil:
		return id, err
	}
	if err := s.builder.Engine.StartContainer(ctx, id); err != nil {
		return id, serviceFailure(service, "could not be started", err)
	}
	return id, nil
}

// create records and creates one container of the stack, capped and labelled,
// and answers its ID whenever it was created. A creation is not cut off by ctx,
// so that no container is made that goes unnoticed.
func (s *Stack) create(ctx context.Context, spec docker.ContainerSpec) (string, error) {
	if s.isRemoving() {
		return "", ErrRemoving
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	spec.Limits, spec.Labels = s.limits, s.builder.containerLabels(s.taskID, s.claimID, spec.Name)
	if err := s.builder.Records.RecordContainer(s.taskID, spec.Name); err != nil {
		return "", fmt.Errorf("record the container %s: %w", spec.Name, err)
	}

	created, err := s.builder.Engine.CreateContainer(context.WithoutCancel(ctx), spec)
	if err != nil {
		return "", &creationError{cause: err}
	}
	if limitDiscarded(created.Warnings) {
		return created.ID, errLimitDiscarded
	}
	return created.ID, ctx.Err()
}

// discard removes the containers of a service that did not start.
func (s *Stack) discard(ctx context.Context, containers []string) error {
	ctx, cancel := context.WithTimeout(ctx, s.builder.cleanupLimit())
	defer cancel()

	var failures []error
	for _, id := range containers {
		if id == "" {
			continue
		}
		failures = append(failures, gone(ctx, id, func() error { return s.builder.Engine.RemoveContainer(ctx, id) }))
	}
	return errors.Join(failures...)
}

// running looks at the service's container, which fails the wait once it has
// stopped.
func (s *Stack) running(ctx context.Context, service, id string) (docker.Container, error) {
	state, err := s.builder.Engine.InspectContainer(ctx, id)
	if err != nil {
		return state, serviceFailure(service, "could not be looked at", err)
	}
	if !state.Running {
		return state, notHealthy(service, fmt.Sprintf("exited with code %d before it was healthy", state.ExitCode))
	}
	return state, nil
}

func (s *Stack) awaitHealthCheck(ctx context.Context, service, id string) error {
	for {
		state, err := s.running(ctx, service, id)
		switch {
		case err != nil:
			return err
		case state.Health == healthy:
			return nil
		case state.Health == unhealthy:
			return notHealthy(service, "failed its health check")
		}
		if err := pause(ctx, s.builder.healthPoll()); err != nil {
			return err
		}
	}
}
