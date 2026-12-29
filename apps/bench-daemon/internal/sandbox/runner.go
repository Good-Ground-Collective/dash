package sandbox

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

// RunnerSpec is the runner of a boxed task: what it is told and the folders of
// this machine it sees.
type RunnerSpec struct {
	// Env holds NAME=value entries. The image's own are the only others.
	Env []string
	// Script is the runner program, whose folder is mounted read-only.
	Script string
	// Task is the task's clone, Mailbox and Hooks the run's state folders,
	// Token the folder of its GitHub token and Mission that of a mission's
	// settings, empty for a task that is no mission.
	Task, Mailbox, Hooks, Token, Mission string
}

// mounts are all that the runner's container has of this machine, and the
// package store its repository's tasks share, when store names one.
func (r RunnerSpec) mounts(store string) []docker.Mount {
	bind := func(source, target string, readOnly bool) docker.Mount {
		return docker.Mount{Type: docker.BindMount, Source: source, Target: target, ReadOnly: readOnly}
	}
	mounts := []docker.Mount{
		bind(r.Task, TaskMount, false),
		bind(r.Mailbox, MailboxMount, false),
		bind(r.Hooks, HooksMount, false),
		bind(r.Token, TokenMount, true),
		bind(filepath.Dir(r.Script), RunnerMount, true),
	}
	if store != "" {
		mounts = append(mounts, docker.Mount{Type: docker.VolumeMount, Source: store, Target: StoreMount})
	}
	if r.Mission != "" {
		mounts = append(mounts, bind(r.Mission, MissionMount, true))
	}
	return mounts
}

// Runner is the created container of a boxed task's runner. Each call but Wait
// is bounded by the engine client's own limit.
type Runner struct {
	engine docker.Engine
	id     string
}

// CreateRunner creates the runner's container on the stack, without starting
// it. It runs as the bench's user in the task's image, behind the stack's block
// when it has one.
func (s *Stack) CreateRunner(ctx context.Context, runner RunnerSpec) (*Runner, error) {
	ctx, done, err := s.begin(ctx)
	if err != nil {
		return nil, err
	}
	defer done()

	spec := docker.ContainerSpec{
		Name:       runnerContainerName(s.taskID),
		Image:      s.Image,
		Entrypoint: []string{"node"},
		Command:    []string{path.Join(RunnerMount, filepath.Base(runner.Script))},
		Env:        runner.Env,
		User:       fmt.Sprintf("%d:%d", os.Getuid(), os.Getgid()),
		WorkingDir: TaskMount,
		OpenStdin:  true,
		Mounts:     runner.mounts(s.store),
		Unlogged:   true,
		Namespace:  s.namespace,
	}
	if s.namespace == "" {
		spec.Network = s.Network
	}
	id, err := s.create(ctx, spec)
	if err != nil {
		return nil, fmt.Errorf("create the runner's container: %w", err)
	}
	return &Runner{engine: s.builder.Engine, id: id}, nil
}

// prepareRunner makes what the runner's container needs before it can be
// created: the package store, and the namespace with the block unless the task
// may reach the local network.
func (s *Stack) prepareRunner(ctx context.Context) error {
	if s.store != "" {
		if err := s.hold.take(ctx, s.store); err != nil {
			return fmt.Errorf("make the package store: %w", err)
		}
		if err := s.ensureStore(ctx); err != nil {
			return fmt.Errorf("make the package store: %w", err)
		}
	}
	if !s.isolated {
		return nil
	}
	namespace, err := s.isolate(ctx, holderContainerName(s.taskID), nil)
	s.namespace = namespace
	return err
}

// ensureStore makes the package store of the task's repository. A new volume takes the mode of
// the image's folder where it is first mounted, so a container of the base
// image, which any user can write to there, mounts it before the task's image
// does.
func (s *Stack) ensureStore(ctx context.Context) (err error) {
	base, err := s.builder.base(ctx)
	if err != nil {
		return err
	}
	volume := docker.VolumeSpec{Name: s.store, Labels: map[string]string{
		LabelBenchDaemon: benchDaemonValue, LabelRepository: s.repository,
	}}
	if bench := s.builder.bench(); bench != "" {
		volume.Labels[LabelBench] = bench
	}
	if err := s.builder.Engine.CreateVolume(ctx, volume); err != nil {
		return err
	}
	id, err := s.create(ctx, docker.ContainerSpec{
		Name:    storeContainerName(s.taskID),
		Image:   base.ID,
		Network: noNetwork,
		Mounts:  []docker.Mount{{Type: docker.VolumeMount, Source: s.store, Target: StoreMount}},
	})
	if id != "" {
		defer func() { err = errors.Join(err, s.discard(context.WithoutCancel(ctx), []string{id})) }()
	}
	return err
}

// Attach opens the runner's input and output, which is done before Start so
// that nothing is missed. The stream lives as long as ctx.
func (r *Runner) Attach(ctx context.Context) (docker.Stream, error) {
	return r.engine.AttachContainer(ctx, r.id)
}

// Start starts the runner.
func (r *Runner) Start(ctx context.Context) error { return r.engine.StartContainer(ctx, r.id) }

// Wait answers the exit code of the started runner once it stops.
func (r *Runner) Wait(ctx context.Context) (int, error) { return r.engine.WaitContainer(ctx, r.id) }

// Kill kills the runner. One that is not running, or gone, is not an error.
func (r *Runner) Kill(ctx context.Context) error {
	err := r.engine.KillContainer(ctx, r.id)
	if errors.Is(err, docker.ErrConflict) || errors.Is(err, docker.ErrNotFound) {
		return nil
	}
	return err
}

// Remove removes the runner's container, killing it first if it runs.
func (r *Runner) Remove(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, defaultCleanup)
	defer cancel()
	return gone(ctx, r.id, func() error { return r.engine.RemoveContainer(ctx, r.id) })
}
