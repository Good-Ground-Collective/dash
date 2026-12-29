package sandbox_test

import (
	"context"
	"errors"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

// stuckRemovals is an engine whose removals of images and volumes wait for
// release.
type stuckRemovals struct {
	docker.Engine

	once     sync.Once
	removing chan struct{}
	release  chan struct{}
}

func (e *stuckRemovals) wait() {
	e.once.Do(func() { close(e.removing) })
	<-e.release
}

func (e *stuckRemovals) RemoveImage(ctx context.Context, ref string) error {
	e.wait()
	return e.Engine.RemoveImage(ctx, ref)
}

func (e *stuckRemovals) RemoveVolume(ctx context.Context, name string) error {
	e.wait()
	return e.Engine.RemoveVolume(ctx, name)
}

func TestABuildWaitingForARemovalEndsWithItsContextAndHoldsNothing(t *testing.T) {
	cases := map[string]func(h *harness, stack *sandbox.Stack) *diskEngine{
		"of its image": func(_ *harness, stack *sandbox.Stack) *diskEngine {
			return &diskEngine{images: []docker.ImageUsage{builtImage(stack.Image, "dash-sandbox/a:1", myBench, 1)}}
		},
		"of its package store": func(h *harness, _ *sandbox.Stack) *diskEngine {
			return &diskEngine{volumes: []docker.VolumeUsage{store(h.log.after("create volume "), myBench, 10, 0, 1)}}
		},
	}
	for name, leftOnDisk := range cases {
		t.Run(name, func(t *testing.T) {
			h := benchHarness()
			request := sandbox.Request{TaskID: taskID, ClaimID: "claim-1", Repository: "Owner/Name", Dir: repository(t, nil), Boxed: true, LocalNetwork: true}
			first, err := h.builder.Build(t.Context(), request)
			if err != nil {
				t.Fatalf("Build() failed: %v", err)
			}
			if err := first.Remove(t.Context()); err != nil {
				t.Fatalf("Remove() failed: %v", err)
			}
			disk := leftOnDisk(h, first)
			images, volumes := slices.Clone(disk.images), slices.Clone(disk.volumes)
			engine := &stuckRemovals{Engine: diskOver{Engine: h.engine, disk: disk}, removing: make(chan struct{}), release: make(chan struct{})}
			h.builder.Engine = engine
			h.builder.DiskLimits = func() (sandbox.DiskLimits, error) { return sandbox.DiskLimits{ImageBytes: 2, StoreBytes: 1}, nil }
			release := sync.OnceFunc(func() { close(engine.release) })
			t.Cleanup(release)
			pruned := make(chan error, 1)
			prune := func() { pruned <- h.builder.Prune(t.Context(), keeping()) }
			go prune()
			<-engine.removing

			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			built := make(chan error, 1)
			go func() {
				_, err := h.builder.Build(ctx, request)
				built <- err
			}()
			select {
			case err := <-built:
				t.Fatalf("Build() = %v while what it picks is being removed, want it to wait", err)
			case <-time.After(50 * time.Millisecond):
			}
			cancel()
			select {
			case err := <-built:
				if !errors.Is(err, context.Canceled) {
					t.Errorf("Build() = %v, want context.Canceled", err)
				}
			case <-time.After(5 * time.Second):
				t.Fatal("Build() still waits for the removal though its context ended")
			}

			release()
			if err := <-pruned; err != nil {
				t.Fatalf("Prune() failed: %v", err)
			}
			disk.images, disk.volumes, disk.removed = images, volumes, nil
			prune()
			if err := <-pruned; err != nil || len(disk.removed) != 1 {
				t.Errorf("the next Prune() = %v having removed %v, want it removed as nothing holds it", err, disk.removed)
			}
		})
	}
}
