package tasks

import (
	"context"
	"fmt"
	"path/filepath"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

// startBoxedRunner creates the runner's container on the task's stack and
// starts it. own holds the run's own state folders.
func (t *taskRun) startBoxedRunner(ctx context.Context, prepared preparation, own Environment, rules *flightRulesRun) (runnerProcess, error) {
	spec := sandbox.RunnerSpec{
		Env:     boxEnvironment(t.assigned.TaskID, prepared.identity, rules),
		Script:  prepared.script,
		Task:    prepared.dir,
		Mailbox: own.AgenticStateDir,
		Hooks:   own.DashStateDir,
		Token:   prepared.identity.folder.dir,
	}
	if rules != nil {
		spec.Mission = filepath.Dir(rules.configPath)
	}

	container, err := prepared.stack.CreateRunner(ctx, spec)
	if err != nil {
		return nil, err
	}
	runner, err := startContainerRunner(ctx, container, t.secrets)
	if err != nil {
		return nil, fmt.Errorf("start the task's container: %w", err)
	}
	return runner, nil
}
