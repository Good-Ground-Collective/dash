package tasks_test

import (
	"context"
	"errors"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

// elsewhereEngine mounts another path in place of one of a test's folders, so
// that the engine answers as it does for a folder it is not given.
type elsewhereEngine struct {
	*markedEngine
	mount     int
	elsewhere string
}

func (e *elsewhereEngine) CreateContainer(ctx context.Context, spec docker.ContainerSpec) (docker.Created, error) {
	if e.elsewhere != "" {
		spec.Mounts[e.mount].Source = e.elsewhere
	}
	return e.markedEngine.CreateContainer(ctx, spec)
}

func TestTheSharedFoldersCheckAgainstARealEngine(t *testing.T) {
	marked, image := testImage(t, "folders", "FROM node:24-alpine\n")
	root := t.TempDir()
	shared, places := benchFolders(t, root)
	engine := &elsewhereEngine{markedEngine: marked}
	builder := &sandbox.Builder{Engine: engine, Version: "dev", DevelopmentImage: image, Folders: shared}
	ctx, stop := context.WithCancel(context.Background())
	tests := builder.FolderTests()
	var running sync.WaitGroup
	running.Go(func() { tests.Run(ctx, nil) })
	t.Cleanup(func() {
		stop()
		running.Wait()
	})
	check := func(t *testing.T) error {
		t.Helper()
		select {
		case <-tests.Tested():
		default:
		}
		if err := builder.CheckFolders(t.Context()); !errors.Is(err, toolchain.ErrFoldersUntested) {
			return err
		}
		select {
		case <-tests.Tested():
		case <-time.After(2 * time.Minute):
			t.Fatal("no test of the folders ended")
		}
		return builder.CheckFolders(t.Context())
	}
	wantClean := func(t *testing.T) {
		t.Helper()
		if left := marked.left(t); len(left) != 0 {
			t.Errorf("left containers %v", left)
		}
		wantEmpty(t, places)
	}

	if err := check(t); err != nil {
		t.Fatalf("CheckFolders() of folders the engine has = %v, want nil", err)
	}
	wantClean(t)

	empty := t.TempDir()
	for i, place := range places {
		for how, elsewhere := range map[string]string{"missing": filepath.Join(empty, "missing"), "empty": empty} {
			t.Run(filepath.Base(place)+" "+how, func(t *testing.T) {
				engine.mount, engine.elsewhere = i, elsewhere
				builder.ForgetFolders()

				if err := check(t); !errors.Is(err, docker.ErrMount) {
					t.Errorf("CheckFolders() = %v, want ErrMount", err)
				}
				wantClean(t)
			})
		}
	}

	engine.elsewhere = ""
	builder.ForgetFolders()
	if err := check(t); err != nil {
		t.Errorf("CheckFolders() once the engine has the folders again = %v, want nil", err)
	}
	wantClean(t)
}
