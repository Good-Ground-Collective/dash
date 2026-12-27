package main

import (
	"context"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

type noRuntime struct{}

func (noRuntime) Blocker(context.Context) (string, bool) { return "no runtime", true }

func TestSandboxBlockerIsOnlyHeededWhenARuntimeIsRequired(t *testing.T) {
	if got := sandboxBlocker(true, noRuntime{}); got != (noRuntime{}) {
		t.Errorf("sandboxBlocker(true) = %v, want the check", got)
	}
	if got := sandboxBlocker(false, noRuntime{}); got != nil {
		t.Errorf("sandboxBlocker(false) = %v, want nil", got)
	}
}

func TestABenchWithNoRuntimeStillTakesTasks(t *testing.T) {
	if got := sandboxBlocker(tasks.SandboxRequired, noRuntime{}); got != nil {
		t.Errorf("sandboxBlocker(SandboxRequired) = %v, so a bench with no runtime would take no tasks", got)
	}
}
