package sandbox_test

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

const answerLimit = 250 * time.Millisecond

// stuckEngine is a fake engine that, like the real client, fails a call whose
// context has ended, and that can hold on to what it is asked to remove.
type stuckEngine struct {
	*fakeEngine

	// remove answers for the removal of the object of that ID, and false to
	// leave it to the fake.
	remove func(ctx context.Context, id string, attempt int) (bool, error)
	asked  map[string]int
}

func (e *stuckEngine) removal(ctx context.Context, id string) (bool, error) {
	if ctx.Err() != nil {
		return true, ctx.Err()
	}
	e.asked[id]++
	return e.remove(ctx, id, e.asked[id])
}

func (e *stuckEngine) RemoveContainer(ctx context.Context, id string) error {
	if answered, err := e.removal(ctx, id); answered {
		return err
	}
	return e.fakeEngine.RemoveContainer(ctx, id)
}

func (e *stuckEngine) RemoveNetwork(ctx context.Context, id string) error {
	if answered, err := e.removal(ctx, id); answered {
		return err
	}
	return e.fakeEngine.RemoveNetwork(ctx, id)
}

func (e *stuckEngine) ListNetworks(ctx context.Context, labels map[string]string) ([]docker.Network, error) {
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	return e.fakeEngine.ListNetworks(ctx, labels)
}

func conflicting(context.Context, string, int) (bool, error) { return true, docker.ErrConflict }

func hanging(ctx context.Context, _ string, _ int) (bool, error) {
	<-ctx.Done()
	return true, ctx.Err()
}

func hangingOnceRefused(ctx context.Context, id string, attempt int) (bool, error) {
	if attempt == 1 {
		return conflicting(ctx, id, attempt)
	}
	return hanging(ctx, id, attempt)
}

// slow removes, but only once the caller's time is used up.
func slow(ctx context.Context, _ string, _ int) (bool, error) {
	<-ctx.Done()
	return false, nil
}

func TestARemovalThatRunsOutOfTimeSaysWhetherTheEngineAnswered(t *testing.T) {
	cases := []struct {
		name     string
		remove   func(context.Context, string, int) (bool, error)
		networks []string
		silent   bool
		left     []string
	}{
		{name: "it keeps refusing a container", remove: conflicting, left: []string{"dash-task-task-1.db"}},
		{name: "the time ends during a retry", remove: hangingOnceRefused, left: []string{"dash-task-task-1.db"}},
		{name: "it keeps refusing a network, with another after it", remove: conflicting, networks: []string{"dash-task-task-1", "dash-task-task-1-more"}, left: []string{"dash-task-task-1", "dash-task-task-1-more"}},
		{name: "it never answers", remove: hanging, silent: true},
		{name: "it never answers for a network", remove: hanging, networks: []string{"dash-task-task-1"}, silent: true},
	}
	for _, test := range cases {
		for _, call := range []string{"Sweep", "Remove"} {
			t.Run(call+", "+test.name, func(t *testing.T) {
				h := benchHarness()
				if len(test.networks) == 0 {
					seed(t, h, "dash-task-task-1.db", marked(myBench, "dash-task-task-1.db"))
				}
				for _, name := range test.networks {
					if _, err := h.engine.CreateNetwork(t.Context(), docker.NetworkSpec{Name: name, Labels: marked(myBench, "")}); err != nil {
						t.Fatal(err)
					}
				}
				h.builder.Engine = &stuckEngine{fakeEngine: h.engine, remove: test.remove, asked: map[string]int{}}
				limited, cancel := context.WithTimeout(t.Context(), answerLimit)
				defer cancel()

				var err error
				if call == "Sweep" {
					err = h.builder.Sweep(limited)
				} else {
					err = h.builder.Remove(limited, taskID)
				}

				if err == nil || errors.Is(err, context.DeadlineExceeded) != test.silent {
					t.Fatalf("%s() = %v, want an error that says the engine did not answer: %v", call, err, test.silent)
				}
				for _, name := range test.left {
					if !strings.Contains(err.Error(), name+" was left") {
						t.Errorf("%s() = %v, want it to name %s", call, err, name)
					}
				}
				if slices.Contains(h.log.all(), "forget "+taskID) {
					t.Errorf("%s() dropped the record of what was left", call)
				}
			})
		}
	}
}

func TestWhatThereWasNoTimeToAskAboutIsNotTakenForSilence(t *testing.T) {
	for _, call := range []string{"Sweep", "Remove"} {
		t.Run(call, func(t *testing.T) {
			h := benchHarness()
			seed(t, h, "dash-task-task-1.db", marked(myBench, "dash-task-task-1.db"))
			if _, err := h.engine.CreateNetwork(t.Context(), docker.NetworkSpec{Name: "dash-task-task-1", Labels: marked(myBench, "")}); err != nil {
				t.Fatal(err)
			}
			h.builder.Engine = &stuckEngine{fakeEngine: h.engine, remove: slow, asked: map[string]int{}}
			limited, cancel := context.WithTimeout(t.Context(), answerLimit)
			defer cancel()

			var err error
			if call == "Sweep" {
				err = h.builder.Sweep(limited)
			} else {
				err = h.builder.Remove(limited, taskID)
			}

			if err == nil || errors.Is(err, context.DeadlineExceeded) {
				t.Errorf("%s() = %v, want an error for the network, and not one of silence", call, err)
			}
		})
	}
}

func TestARemovalCancelledWhileItIsRefusedSaysSo(t *testing.T) {
	h := benchHarness()
	seed(t, h, "dash-task-task-1.db", marked(myBench, "dash-task-task-1.db"))
	ended, cancel := context.WithCancel(t.Context())
	h.builder.Engine = &stuckEngine{fakeEngine: h.engine, asked: map[string]int{}, remove: func(ctx context.Context, id string, attempt int) (bool, error) {
		cancel()
		return conflicting(ctx, id, attempt)
	}}

	err := h.builder.Remove(ended, taskID)

	if !errors.Is(err, context.Canceled) || !errors.Is(err, docker.ErrConflict) {
		t.Errorf("Remove() = %v, want the refusal and the cancellation", err)
	}
}
