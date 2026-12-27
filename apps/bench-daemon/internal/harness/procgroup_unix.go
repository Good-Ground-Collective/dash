//go:build unix

package harness

import (
	"errors"
	"os"
	"os/exec"
	"syscall"
)

// leadGroup makes the command lead a process group of its own, and has a
// cancelled context ask the whole group to end. git then removes its lock files.
// The group is in a session of its own, without a terminal: one in the
// background of a terminal is suspended for good when it asks something there.
func leadGroup(command *exec.Cmd) {
	command.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	command.Cancel = func() error {
		err := syscall.Kill(-command.Process.Pid, syscall.SIGTERM)
		if errors.Is(err, syscall.ESRCH) {
			return os.ErrProcessDone
		}
		return err
	}
}

// killGroup kills what is left of the group of a command that has ended.
func killGroup(command *exec.Cmd) {
	if command.Process != nil {
		_ = syscall.Kill(-command.Process.Pid, syscall.SIGKILL)
	}
}
