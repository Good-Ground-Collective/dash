package tasks

import "context"

// RunnerSource finds the program that runs a task.
type RunnerSource interface {
	// Command answers the Node program and the runner script to run with it.
	Command(ctx context.Context) (node string, script string, err error)
}
