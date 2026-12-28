package tasks

import (
	"context"
	"time"
)

// StopRunnersWith has the workspaces stop the runners an earlier daemon left with
// stop, as no process a test may start withstands being killed.
func (g *GitWorkspaces) StopRunnersWith(stop func(ctx context.Context, runner RunnerProcess, grace time.Duration) error) {
	g.stopRunner = stop
}
