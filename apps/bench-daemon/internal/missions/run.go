package missions

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os/exec"
	"strings"
	"time"
)

const (
	program         = "flight-rules"
	maxStdoutBytes  = 4 << 20
	keptStderrBytes = 4 << 10
	loggedStderr    = 400
	killedGrace     = 2 * time.Second
)

// ran is how one `flight-rules mission status` went. ExitStatus is nil when
// the command did not run to an exit, and Problem says why in that case.
type ran struct {
	Stdout     []byte
	Stderr     string
	ExitStatus *int
	Problem    string
}

// runStatus runs the command in the record's directory, never through a shell,
// with no input, in the given environment, and gives it until timeout. Output and errors are kept apart, and a run that prints more than
// maxStdoutBytes is a problem, since its output cannot be the whole snapshot.
func runStatus(ctx context.Context, environment statusEnvironment, path string, record Record, timeout time.Duration) ran {
	running, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	var stdout cappedBuffer
	var stderr tailBuffer
	process := exec.CommandContext(running, path, "mission", "status", record.Kind, record.ID)
	process.Dir = record.Cwd
	process.Env = environment.Env
	process.Stdout = &stdout
	process.Stderr = &stderr
	process.WaitDelay = killedGrace

	err := process.Run()
	result := ran{
		Stdout: []byte(environment.Redactor.redact(stdout.kept.String())),
		Stderr: environment.Redactor.redact(stderr.String()),
	}

	var exited *exec.ExitError
	switch {
	case errors.Is(running.Err(), context.DeadlineExceeded):
		result.Problem = fmt.Sprintf("stopped after %s", timeout)
	case err == nil:
		status := 0
		result.ExitStatus = &status
	case errors.As(err, &exited):
		status := exited.ExitCode()
		result.ExitStatus = &status
	default:
		result.Problem = environment.Redactor.redact(fmt.Sprintf("could not run %s: %v", program, err))
	}
	if result.Problem == "" && stdout.overflowed {
		result.Problem = fmt.Sprintf("printed more than %d bytes", maxStdoutBytes)
	}
	return result
}

// cappedBuffer keeps the first maxStdoutBytes written to it.
type cappedBuffer struct {
	kept       bytes.Buffer
	overflowed bool
}

func (b *cappedBuffer) Write(p []byte) (int, error) {
	room := maxStdoutBytes - b.kept.Len()
	if len(p) > room {
		b.overflowed = true
	}
	if room > 0 {
		b.kept.Write(p[:min(room, len(p))])
	}
	return len(p), nil
}

// tailBuffer keeps the last keptStderrBytes written to it, since the end of a
// program's complaint says what went wrong.
type tailBuffer struct {
	kept []byte
}

func (b *tailBuffer) Write(p []byte) (int, error) {
	b.kept = append(b.kept, p...)
	if extra := len(b.kept) - keptStderrBytes; extra > 0 {
		b.kept = b.kept[extra:]
	}
	return len(p), nil
}

func (b *tailBuffer) String() string {
	return string(b.kept)
}

func stderrTail(stderr string) string {
	flat := strings.Join(strings.Fields(stderr), " ")
	if len(flat) > loggedStderr {
		flat = "..." + flat[len(flat)-loggedStderr:]
	}
	return flat
}
