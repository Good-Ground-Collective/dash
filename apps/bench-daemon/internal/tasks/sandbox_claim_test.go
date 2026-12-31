package tasks_test

import (
	"context"
	"strings"
	"sync"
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

// unseenFolders are folders that answer err until they pass.
type unseenFolders struct {
	err    error
	shared atomic.Bool
}

func (f *unseenFolders) CheckFolders(context.Context) error {
	if !f.shared.Load() {
		return f.err
	}
	return nil
}

func (*unseenFolders) ForgetFolders() {}

func TestSupervisorTakesNoTaskUntilTheTestOfTheBenchsFoldersPasses(t *testing.T) {
	cases := map[string]struct {
		err    error
		reason string
	}{
		"not yet tested": {err: toolchain.ErrFoldersUntested, reason: "has not yet checked"},
		"not seen":       {err: docker.ErrMount, reason: "can't see the bench's folders"},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			engine := &startingEngine{}
			engine.up.Store(true)
			folders := &unseenFolders{err: test.err}
			b := newBench(t, "done")
			b.supervisor.Sandbox = toolchain.SandboxCheck{Engine: onlyDockers{engine}, Folders: folders, RunsTasks: true}
			b.server.QueueTask("Why?")
			b.start()
			waitFor(t, "several polls", func() bool { return b.link.fetched() >= 5 })

			if claimed := b.link.claimed(); len(claimed) != 0 {
				t.Errorf("claimed %v before the folders passed, want nothing", claimed)
			}
			if reason := b.supervisor.Reason(t.Context()); !strings.Contains(reason, test.reason) {
				t.Errorf("Reason() = %q, want it to say %q", reason, test.reason)
			}

			folders.shared.Store(true)

			b.waitForResult()
		})
	}
}

// changingFolders are folders that never pass, for a reason that can change.
type changingFolders struct {
	mu  sync.Mutex
	err error
}

func (f *changingFolders) fail(err error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.err = err
}

func (f *changingFolders) CheckFolders(context.Context) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.err
}

func (*changingFolders) ForgetFolders() {}

func TestSupervisorSaysEachNewReasonItIsBlockedOnce(t *testing.T) {
	engine := &startingEngine{}
	engine.up.Store(true)
	folders := &changingFolders{err: toolchain.ErrFoldersUntested}
	b := newBench(t, "done")
	b.supervisor.Sandbox = toolchain.SandboxCheck{Engine: onlyDockers{engine}, Folders: folders, RunsTasks: true}
	b.start()
	polls := func() {
		from := b.link.fetched()
		waitFor(t, "several polls", func() bool { return b.link.fetched() >= from+5 })
	}
	polls()
	first := b.supervisor.Reason(t.Context())

	folders.fail(docker.ErrMount)
	polls()
	second := b.supervisor.Reason(t.Context())
	polls()

	if first == second {
		t.Fatalf("Reason() stayed %q, want another reason", first)
	}
	for _, reason := range []string{first, second} {
		if said := strings.Count(b.output.String(), reason); said != 1 {
			t.Errorf("logged %q %d times, want once", reason, said)
		}
	}
}

// onlyDockers is the engine as Docker's own.
type onlyDockers struct{ *startingEngine }

func (e onlyDockers) Version(ctx context.Context) (docker.Version, error) {
	version, err := e.startingEngine.Version(ctx)
	version.Components = []string{"Engine"}
	return version, err
}
