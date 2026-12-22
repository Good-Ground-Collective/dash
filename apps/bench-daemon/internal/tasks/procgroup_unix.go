//go:build unix

package tasks

import (
	"context"
	"errors"
	"os/exec"
	"syscall"
	"time"
)

// inOwnProcessGroup makes the child lead a new process group, so everything it
// starts can be stopped with it.
func inOwnProcessGroup(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
}

// killProcessGroup kills the child and everything in its process group. A group
// with no member left is not an error.
func killProcessGroup(cmd *exec.Cmd) error {
	if cmd.Process == nil {
		return nil
	}
	err := syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
	if err != nil && !errors.Is(err, syscall.ESRCH) {
		return err
	}
	return nil
}

// endGroup asks the process group to end with SIGTERM, and kills it with
// SIGKILL when a member is still there after grace. A group with no member
// left is not an error.
func endGroup(ctx context.Context, group int, grace time.Duration) error {
	if err := syscall.Kill(-group, syscall.SIGTERM); err != nil {
		return ignoreGone(err)
	}
	deadline := time.NewTimer(grace)
	defer deadline.Stop()
	poll := time.NewTicker(leftoverPoll)
	defer poll.Stop()
	for {
		if errors.Is(syscall.Kill(-group, 0), syscall.ESRCH) {
			return nil
		}
		select {
		case <-poll.C:
		case <-deadline.C:
			return ignoreGone(syscall.Kill(-group, syscall.SIGKILL))
		case <-ctx.Done():
			return ignoreGone(syscall.Kill(-group, syscall.SIGKILL))
		}
	}
}

func ignoreGone(err error) error {
	if errors.Is(err, syscall.ESRCH) {
		return nil
	}
	return err
}
