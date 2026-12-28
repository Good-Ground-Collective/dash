//go:build !runnerbundle

package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

func TestNewTasksIsOffWithTheReasonWhenNoRunnerIsNamed(t *testing.T) {
	tools := tasks.ToolchainEnv{Store: toolchain.NewStore(t.TempDir())}

	supervisor, off := newTasks("", t.TempDir(), tools, t.TempDir(), t.TempDir(), harness.ExecRunner{}, harness.ClaudeSettings{Home: t.TempDir()}, nil, t.TempDir(), &sandbox.Builder{})

	if supervisor != nil {
		t.Errorf("newTasks() supervisor = %v, want nil", supervisor)
	}
	if !strings.Contains(off, "tasks are off") {
		t.Errorf("newTasks() reason = %q, want it to say tasks are off", off)
	}
}

func TestNewTasksRunsTheDevelopmentRunnerWhenTheBuildEmbedsNone(t *testing.T) {
	script := filepath.Join(t.TempDir(), "runner.mjs")
	if err := os.WriteFile(script, []byte("export {}\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	tools := tasks.ToolchainEnv{Store: toolchain.NewStore(t.TempDir())}

	supervisor, off := newTasks(script, t.TempDir(), tools, t.TempDir(), t.TempDir(), harness.ExecRunner{}, harness.ClaudeSettings{Home: t.TempDir()}, noRuntime{}, t.TempDir(), &sandbox.Builder{})

	if supervisor == nil || off != "" {
		t.Fatalf("newTasks() = %v, %q, want a supervisor and no reason", supervisor, off)
	}
	if supervisor.ClaudeSettings == nil {
		t.Error("newTasks() has no ClaudeSettings, so a bench whose settings redirect the token would take tasks")
	}
	if supervisor.GitVersion == nil {
		t.Error("newTasks() has no GitVersion check, so a bench with an old git would take tasks")
	}
	if supervisor.Sandbox != (noRuntime{}) {
		t.Error("newTasks() does not heed the sandbox check, so a bench with no runtime would take tasks")
	}
	if supervisor.Stacks == nil || supervisor.Boxing == nil {
		t.Errorf("newTasks() has stacks %v and boxing %v, so a task would run on this machine", supervisor.Stacks, supervisor.Boxing)
	}
	if supervisor.Masker == nil {
		t.Error("newTasks() has no Masker, so a run's credentials would be forwarded unmasked")
	}
}
