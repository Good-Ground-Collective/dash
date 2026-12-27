package tasks_test

import (
	"context"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

// startingEngine is no engine at all until it is up.
type startingEngine struct{ up atomic.Bool }

func (e *startingEngine) Ping(context.Context) error {
	if !e.up.Load() {
		return docker.ErrUnavailable
	}
	return nil
}

func (e *startingEngine) Version(context.Context) (docker.Version, error) {
	return docker.Version{Engine: "29.4.0", APIVersion: "1.54"}, nil
}

func TestSupervisorTakesNoTaskUntilTheContainerRuntimeAnswers(t *testing.T) {
	engine := &startingEngine{}
	b := newBench(t, "done")
	b.supervisor.Sandbox = toolchain.SandboxCheck{Engine: engine}
	b.server.QueueTask("Why?")
	b.start()
	waitFor(t, "several polls", func() bool { return b.link.fetched() >= 5 })

	if claimed := b.link.claimed(); len(claimed) != 0 {
		t.Errorf("claimed %v with no container runtime, want nothing", claimed)
	}
	if reason := b.supervisor.Reason(t.Context()); !strings.Contains(reason, "No container runtime") {
		t.Errorf("Reason() = %q, want it to name the missing runtime", reason)
	}

	engine.up.Store(true)

	b.waitForResult()
	if reason := b.supervisor.Reason(t.Context()); reason != "" {
		t.Errorf("Reason() = %q once the runtime answers, want none", reason)
	}
}

func TestCloneKeepsTheSandboxCheck(t *testing.T) {
	b := newBench(t, "done")
	b.supervisor.Sandbox = toolchain.SandboxCheck{Engine: &startingEngine{}}

	if reason := b.supervisor.Clone().Reason(t.Context()); !strings.Contains(reason, "No container runtime") {
		t.Errorf("Clone().Reason() = %q, want the sandbox check kept", reason)
	}
}
