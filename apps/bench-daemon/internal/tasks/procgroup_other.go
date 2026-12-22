//go:build !unix

package tasks

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"time"
)

// inOwnProcessGroup does nothing here: this system has no process groups to
// start the child in.
func inOwnProcessGroup(*exec.Cmd) {}

// killProcessGroup kills the child only, as this system gives no way to reach
// what it started.
func killProcessGroup(cmd *exec.Cmd) error {
	if cmd.Process == nil {
		return nil
	}
	err := cmd.Process.Kill()
	if err != nil && !errors.Is(err, os.ErrProcessDone) {
		return err
	}
	return nil
}

// endGroup does nothing here: this system has no process groups to end.
func endGroup(context.Context, int, time.Duration) error { return nil }
