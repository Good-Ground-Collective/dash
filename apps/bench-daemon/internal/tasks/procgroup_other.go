//go:build !unix

package tasks

import (
	"errors"
	"os"
	"os/exec"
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
