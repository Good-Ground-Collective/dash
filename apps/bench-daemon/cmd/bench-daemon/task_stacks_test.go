package main

import (
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/settings"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

func TestTaskStacksAreOnlyBuiltWhenTasksRunInContainers(t *testing.T) {
	builder := &sandbox.Builder{}

	if got := taskStacks(true, builder); got != builder {
		t.Errorf("taskStacks(true) = %v, want the builder", got)
	}
	if got := taskStacks(false, builder); got != nil {
		t.Errorf("taskStacks(false) = %v, want nil", got)
	}
}

func TestAsShippedNoTaskGetsAStack(t *testing.T) {
	if got := taskStacks(tasks.SandboxRequired, &sandbox.Builder{}); got != nil {
		t.Errorf("taskStacks(SandboxRequired) = %v, so tasks would need a container engine", got)
	}
}

func TestAsShippedNoTaskIsBoxed(t *testing.T) {
	if got := taskBoxing(tasks.SandboxRequired, &tasks.Boxing{}); got != nil {
		t.Errorf("taskBoxing(SandboxRequired) = %v, so tasks would run in containers", got)
	}
	if boxing := (&tasks.Boxing{}); taskBoxing(true, boxing) != boxing {
		t.Error("taskBoxing(true) does not answer what it was given")
	}
}

func TestBenchCapsReadsTheConfigEachTime(t *testing.T) {
	config := settings.NewFile(t.TempDir())
	caps := benchCaps(config)
	before, err := caps()
	if err != nil {
		t.Fatalf("caps() with no config failed: %v", err)
	}
	pids := int64(128)
	saved := settings.Settings{APIURL: "https://dash.example", BenchID: "bench-1", SandboxPIDs: &pids}
	if err := config.Save(saved); err != nil {
		t.Fatalf("Save() failed: %v", err)
	}

	after, err := caps()

	if err != nil || before.PIDs != 4096 || after.PIDs != 128 {
		t.Errorf("caps() = %+v then %+v, %v, want the default and then 128 processes", before, after, err)
	}
}
