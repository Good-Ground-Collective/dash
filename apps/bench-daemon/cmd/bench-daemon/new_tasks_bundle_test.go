//go:build runnerbundle

package main

import (
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

func TestNewTasksRunsTheEmbeddedRunner(t *testing.T) {
	tools := tasks.ToolchainEnv{Store: toolchain.NewStore(t.TempDir())}

	supervisor, off := newTasks("", t.TempDir(), tools, t.TempDir(), t.TempDir(), harness.ExecRunner{}, harness.ClaudeSettings{Home: t.TempDir()}, nil, t.TempDir(), &sandbox.Builder{})

	if supervisor == nil || off != "" {
		t.Errorf("newTasks() = %v, %q, want a supervisor and no reason", supervisor, off)
	}
}
