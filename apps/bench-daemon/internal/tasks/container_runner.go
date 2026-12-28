package tasks

import (
	"context"
	"errors"
	"fmt"
	"io"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/redact"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

// engineWait is how long an engine that does not answer may hold up a runner's
// start or its end.
const engineWait = 30 * time.Second

var errRunnerHeld = errors.New("the runner's container could not be seen to stop")

// containerRunner is a runner that is a container, attached to through the
// engine. ended closes once its output ends, and exited once its exit code is
// known or cannot be.
type containerRunner struct {
	runnerPipes

	container *sandbox.Runner
	stream    docker.Stream
	// release cancels the context the stream and the wait live under.
	release context.CancelFunc

	ended  chan struct{}
	exited chan struct{}

	killing sync.Once
	code    int
	waitErr error
	// exitErr is why the exit code is not known.
	exitErr error
	workers sync.WaitGroup
}

// startContainerRunner attaches to the created runner and then starts it, so
// nothing it writes is missed. The stream does not end with ctx: stopping the
// daemon leaves the runner to wind down, and kill is what ends it.
func startContainerRunner(ctx context.Context, container *sandbox.Runner, secrets redact.Replacer) (*containerRunner, error) {
	streamCtx, release := context.WithCancel(context.WithoutCancel(ctx))
	c := &containerRunner{
		runnerPipes: newRunnerPipes(secrets),
		container:   container,
		release:     release,
		ended:       make(chan struct{}),
		exited:      make(chan struct{}),
	}

	unanswered := time.AfterFunc(engineWait, release)
	stream, err := container.Attach(streamCtx)
	if !unanswered.Stop() && err == nil {
		err = errors.Join(context.DeadlineExceeded, stream.Close())
	}
	if err != nil {
		release()
		return nil, fmt.Errorf("attach to the runner: %w", err)
	}
	c.stream = stream

	if err := container.Start(context.WithoutCancel(ctx)); err != nil {
		release()
		return nil, errors.Join(fmt.Errorf("start the runner: %w", err), stream.Close())
	}

	stdout, written := io.Pipe()
	c.workers.Go(func() {
		defer close(c.ended)
		written.CloseWithError(stream.CopyOutput(written, &c.stderr))
	})
	c.workers.Go(func() {
		defer close(c.exited)
		c.code, c.exitErr = container.Wait(streamCtx)
	})
	c.workers.Go(func() { c.writeLines(stream) })
	c.read(&c.workers, stdout)
	return c, nil
}

// kill kills the container without waiting for the engine, so that the lease
// is still renewed while it answers. An output still open a while later is cut
// off, so an engine that does not answer holds up nothing. A kill that fails is
// not answered: wait removes the container, and answers for one that stays.
func (c *containerRunner) kill() error {
	c.killing.Do(func() {
		c.workers.Go(func() {
			ctx, cancel := context.WithTimeout(context.Background(), engineWait)
			defer cancel()
			_ = c.container.Kill(ctx)

			select {
			case <-c.ended:
			case <-time.After(pipeDelay):
				c.cutOff()
			}
		})
	})
	return nil
}

// cutOff ends the stream and the wait, whatever the engine does.
func (c *containerRunner) cutOff() {
	c.release()
	_ = c.stream.Close()
}

// wait waits for the exit code, a short while for an output that has ended, and
// removes the container, which kills whatever still runs in it.
func (c *containerRunner) wait() error {
	select {
	case <-c.exited:
	case <-time.After(pipeDelay):
	}
	removeErr := c.container.Remove(context.Background())
	if removeErr != nil {
		removeErr = fmt.Errorf("%w: %w", errRunnerHeld, removeErr)
	}
	close(c.closing)
	c.cutOff()
	c.workers.Wait()

	switch {
	case c.exitErr != nil:
		c.waitErr = fmt.Errorf("the runner's exit is not known: %w", c.exitErr)
	case c.code != 0:
		c.waitErr = fmt.Errorf("exit status %d", c.code)
	}
	return removeErr
}

func (c *containerRunner) exitError() error { return c.waitErr }
