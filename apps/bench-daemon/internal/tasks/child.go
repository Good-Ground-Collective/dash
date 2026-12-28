package tasks

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"sync"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/redact"
)

// child is a runner that is a process of this machine. exited closes once the
// process has been waited for.
type child struct {
	runnerPipes

	cmd    *exec.Cmd
	stdin  io.WriteCloser
	exited chan struct{}

	// release cancels the context the process runs under, which ends it.
	release context.CancelFunc

	waitErr  error
	closeErr error
	workers  sync.WaitGroup
}

// startChild starts node running script in dir with env, in its own process
// group, with its stdout read line by line and secrets masked in its stderr. The
// process runs under its own context, which ends with the child and not with
// ctx: stopping the daemon leaves the runner to wind down, and kill is what ends
// it.
func startChild(ctx context.Context, node, script, dir string, env []string, secrets redact.Replacer) (*child, error) {
	runCtx, release := context.WithCancel(context.WithoutCancel(ctx))
	c := &child{
		cmd:         exec.CommandContext(runCtx, node, script),
		runnerPipes: newRunnerPipes(secrets),
		release:     release,
		exited:      make(chan struct{}),
	}
	c.cmd.Dir = dir
	c.cmd.Env = env
	c.cmd.Stderr = &c.stderr
	c.cmd.WaitDelay = pipeDelay
	c.cmd.Cancel = func() error { return killProcessGroup(c.cmd) }
	inOwnProcessGroup(c.cmd)

	stdout, written := io.Pipe()
	c.cmd.Stdout = written

	stdin, err := c.cmd.StdinPipe()
	if err != nil {
		release()
		return nil, fmt.Errorf("open the runner's input: %w", err)
	}
	c.stdin = stdin

	if err := c.cmd.Start(); err != nil {
		release()
		return nil, errors.Join(fmt.Errorf("start the runner: %w", err), written.Close())
	}

	c.workers.Go(func() {
		c.waitErr = c.cmd.Wait()
		c.closeErr = written.Close()
		close(c.exited)
	})
	c.workers.Go(func() { c.writeLines(c.stdin) })
	c.read(&c.workers, stdout)
	return c, nil
}

func (c *child) pid() int { return c.cmd.Process.Pid }

// kill ends the runner's process group and cancels the context it runs under.
// A group with no member left is not an error.
func (c *child) kill() error {
	err := killProcessGroup(c.cmd)
	c.release()
	return err
}

// wait waits for the process and both readers to finish, then kills what the
// runner left running.
func (c *child) wait() error {
	<-c.exited
	close(c.closing)
	inputErr := c.stdin.Close()
	if errors.Is(inputErr, os.ErrClosed) {
		inputErr = nil
	}
	c.workers.Wait()
	return errors.Join(c.closeErr, inputErr, c.kill())
}

func (c *child) exitError() error { return c.waitErr }
