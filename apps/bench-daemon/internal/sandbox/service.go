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

// serviceState is one service of a stack. Holding turn is what starting it
// takes.
type serviceState struct {
	turn    chan struct{}
	started bool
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
	ctx, done, err := s.begin(ctx)
	if err != nil {
		return err
	}
	defer done()

	state := s.service(service.Name)
	select {
	case state.turn <- struct{}{}:
		defer func() { <-state.turn }()
	case <-ctx.Done():
		return ctx.Err()
	}
	if state.started {
		return nil
	}

	containers, err := s.startService(ctx, service)
	if err != nil {
		return errors.Join(err, s.discard(context.WithoutCancel(ctx), containers))
	}
	state.started = true
	return nil
}

// startService answers the containers it created, the service's first.
func (s *Stack) startService(ctx context.Context, service standards.StackService) ([]string, error) {
	image, err := s.serviceImage(ctx, service)
	if err != nil {
		return nil, err
	}

	id, err := s.run(ctx, service.Name, s.serviceSpec(service, image))
	containers := []string{id}
	if err != nil {
		return containers, err
	}

	waiting, cancel := context.WithTimeout(ctx, s.builder.healthLimit())
	defer cancel()
	if service.HealthCheck != nil {
		err = s.awaitHealthCheck(waiting, service.Name, id)
	} else {
		var probe string
		probe, err = s.awaitPort(waiting, service, id)
		containers = append(containers, probe)
	}

	switch {
	case ctx.Err() != nil:
		return containers, ctx.Err()
	case errors.Is(waiting.Err(), context.DeadlineExceeded):
		return containers, serviceFailure(service.Name, "was not healthy in time", nil)
	default:
		return containers, err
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
// capped and labelled, and answers its ID whenever it was created.
func (s *Stack) run(ctx context.Context, service string, spec docker.ContainerSpec) (string, error) {
	if s.isRemoving() {
		return "", ErrRemoving
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	spec.Network, spec.Limits, spec.Labels = s.Network, s.limits, createdLabels(s.taskID, s.claimID)
	if err := s.builder.Records.RecordContainer(s.taskID, spec.Name); err != nil {
		return "", fmt.Errorf("record the container of service %s: %w", service, err)
	}

	created, err := s.builder.Engine.CreateContainer(context.WithoutCancel(ctx), spec)
	if err != nil {
		return "", serviceFailure(service, "could not be created", err)
	}
	if limitDiscarded(created.Warnings) {
		return created.ID, &Error{Message: "the container engine discarded a resource limit, so service " + service + " was not started"}
	}
	if err := ctx.Err(); err != nil {
		return created.ID, err
	}
	if err := s.builder.Engine.StartContainer(ctx, created.ID); err != nil {
		return created.ID, serviceFailure(service, "could not be started", err)
	}
	return created.ID, nil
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
		failures = append(failures, gone(ctx, func() error { return s.builder.Engine.RemoveContainer(ctx, id) }))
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
		return state, serviceFailure(service, fmt.Sprintf("exited with code %d before it was healthy", state.ExitCode), nil)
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
			return serviceFailure(service, "failed its health check", nil)
		}
		if err := pause(ctx, s.builder.healthPoll()); err != nil {
			return err
		}
	}
}
