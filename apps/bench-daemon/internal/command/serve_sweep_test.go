package command_test

import (
	"context"
	"sync"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

// firstSweep notes how often Dash had refused the config when it was swept.
type firstSweep struct {
	refusals func() int

	once    sync.Once
	swept   chan struct{}
	refused int
}

func (s *firstSweep) Sweep(context.Context) error {
	s.once.Do(func() {
		s.refused = s.refusals()
		close(s.swept)
	})
	return nil
}

func (s *firstSweep) Prune(context.Context, sandbox.Kept) error { return nil }

type noStacks struct{ tasks.Stacks }

type noBoxes struct{ tasks.BoxedWorkspaces }

func (noBoxes) Stacked() ([]string, error) { return nil, nil }

func TestServeSweepsContainersBeforeItAsksDashAnything(t *testing.T) {
	s := startupBench(t)
	s.server.SetConfigOutage(true)
	sweep := &firstSweep{refusals: s.server.ConfigRefusals, swept: make(chan struct{})}
	template, _ := newTaskBench(t, doneScript)
	template.Stacks = noStacks{}
	template.Boxing = &tasks.Boxing{Workspaces: noBoxes{}, Cleaner: sweep}
	s.daemon.Tasks = template

	s.start(t)

	waitFor(t, "the sweep", func() bool {
		select {
		case <-sweep.swept:
			return true
		default:
			return false
		}
	})
	waitFor(t, "Dash to be asked", func() bool { return s.server.ConfigRefusals() > 0 })
	s.stop()
	if sweep.refused != 0 {
		t.Errorf("Dash had been asked %d times when the sweep ran, want none", sweep.refused)
	}
}
