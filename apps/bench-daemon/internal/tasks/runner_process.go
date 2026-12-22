package tasks

import (
	"context"
	"errors"
	"fmt"
	"time"
)

const (
	defaultLeftoverGrace = 3 * time.Second
	leftoverPoll         = 20 * time.Millisecond
)

var errNoProcess = errors.New("no such process")

// RunnerProcess names a runner so a later run of the daemon can tell it from
// any other process that comes to have its pid: the runner's pid, the process
// group it leads and when its process started.
type RunnerProcess struct {
	PID     int    `json:"pid"`
	Group   int    `json:"group"`
	Started string `json:"started"`
}

// NewRunnerProcess names the running runner with the pid. A runner leads the
// process group of its own, so the group is the pid.
func NewRunnerProcess(pid int) (RunnerProcess, error) {
	started, err := processStart(pid)
	if err != nil {
		return RunnerProcess{}, fmt.Errorf("identify the runner %d: %w", pid, err)
	}
	return RunnerProcess{PID: pid, Group: pid, Started: started}, nil
}

// stopLeftoverRunner stops what a daemon that died left running: it asks the
// runner's process group to end, and kills it when it has not after
// grace. It signals only a group that still is the runner's: while the
// runner's pid is held by a process that started at another time, the pid was
// reused and nothing is signalled. A pid nobody holds leaves the group the
// runner led, which the system does not hand to another process while any
// member lives.
func stopLeftoverRunner(ctx context.Context, runner RunnerProcess, grace time.Duration) error {
	if runner.PID <= 0 || runner.Group <= 0 || runner.Started == "" {
		return nil
	}
	started, err := processStart(runner.PID)
	switch {
	case errors.Is(err, errNoProcess):
	case err != nil:
		return fmt.Errorf("identify the leftover runner %d: %w", runner.PID, err)
	case started != runner.Started:
		return nil
	}
	return endGroup(ctx, runner.Group, grace)
}
