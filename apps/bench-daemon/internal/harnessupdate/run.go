package harnessupdate

import (
	"context"
	"errors"
	"fmt"
	"os/exec"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
)

const (
	keptOutputBytes = 16 << 10
	killedGrace     = 5 * time.Second
)

// ran is how one update command went. ExitStatus is nil when the command did
// not run to an exit: the program was not found, could not start, or was
// stopped for taking too long.
type ran struct {
	ExitStatus *int
	Output     string
	Problem    string
}

// runCommand runs the command directly, never through a shell, with no input,
// in the environment the daemon runs in, and gives it until timeout.
func runCommand(ctx context.Context, runner harness.ExecRunner, command Command, timeout time.Duration) ran {
	return runKeeping(ctx, runner, command, timeout, keptOutputBytes)
}

// runKeeping is runCommand keeping the last keep bytes of the output, for a
// command whose whole output is read rather than shown.
func runKeeping(ctx context.Context, runner harness.ExecRunner, command Command, timeout time.Duration, keep int) ran {
	path, err := runner.Locate(command.Program)
	if err != nil {
		return ran{Problem: fmt.Sprintf("Could not run %s: %v", command.Program, err)}
	}

	running, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	printed := tailBuffer{limit: keep}
	process := exec.CommandContext(running, path, command.Args...)
	process.Env = runner.Environ()
	process.Stdout = &printed
	process.Stderr = &printed
	process.WaitDelay = killedGrace

	err = process.Run()
	output := printed.String()

	var exited *exec.ExitError
	switch {
	case err == nil:
		status := 0
		return ran{ExitStatus: &status, Output: output}
	case errors.Is(running.Err(), context.DeadlineExceeded):
		return ran{Output: output, Problem: fmt.Sprintf("Stopped %s after %s.", command.Program, timeout)}
	case errors.As(err, &exited):
		status := exited.ExitCode()
		return ran{ExitStatus: &status, Output: output}
	default:
		return ran{Output: output, Problem: fmt.Sprintf("Could not run %s: %v", command.Program, err)}
	}
}

// tailBuffer keeps the last limit bytes written to it, since the end of a
// command's output says how it went.
type tailBuffer struct {
	limit int
	kept  []byte
}

func (b *tailBuffer) Write(p []byte) (int, error) {
	b.kept = append(b.kept, p...)
	if extra := len(b.kept) - b.limit; extra > 0 {
		b.kept = b.kept[extra:]
	}
	return len(p), nil
}

func (b *tailBuffer) String() string {
	return string(b.kept)
}
