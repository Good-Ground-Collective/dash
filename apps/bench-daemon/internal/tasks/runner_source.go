package tasks

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
)

// RunnerVariable names the environment variable that holds the absolute path
// of a runner script to run tasks with.
const RunnerVariable = "BENCH_DAEMON_RUNNER"

// RunnerSource finds the program that runs a task.
type RunnerSource interface {
	// Command answers the Node program and the runner script to run with it.
	Command(ctx context.Context) (node string, script string, err error)
}

// NodeFinder says where the bench's Node is.
type NodeFinder interface {
	// Node answers the absolute path of the node program.
	Node() (string, error)
}

// FileRunner runs a runner script that is a file on this bench, with the
// bench's Node.
type FileRunner struct {
	// Script is the absolute path of the runner script.
	Script string

	// Tools finds Node.
	Tools NodeFinder
}

// Command answers the bench's Node and the script, which it checks is still
// there.
func (r FileRunner) Command(context.Context) (string, string, error) {
	node, err := r.Tools.Node()
	if err != nil {
		return "", "", err
	}
	if _, err := os.Stat(r.Script); err != nil {
		return "", "", fmt.Errorf("find the runner script: %w", err)
	}
	return node, r.Script, nil
}

// RunnerFromEnvironment answers the FileRunner that RunnerVariable names, and
// says whether it names one. A variable that is unset or not an absolute path
// leaves the bench without a runner, so it runs no tasks.
func RunnerFromEnvironment(getenv func(string) string, tools NodeFinder) (FileRunner, bool) {
	script := getenv(RunnerVariable)
	if script == "" || !filepath.IsAbs(script) {
		return FileRunner{}, false
	}
	return FileRunner{Script: script, Tools: tools}, true
}
