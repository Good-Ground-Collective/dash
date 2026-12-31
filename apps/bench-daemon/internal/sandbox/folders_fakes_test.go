package sandbox_test

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

// slowEngine is the fake engine with a version that can change and a test
// container that can be held up.
type slowEngine struct {
	*fakeEngine
	// beforeStart, when set, runs before a container starts, and its error fails the
	// start.
	beforeStart func(ctx context.Context) error
}

func (e *slowEngine) StartContainer(ctx context.Context, id string) error {
	if e.beforeStart != nil {
		if err := e.beforeStart(ctx); err != nil {
			return err
		}
	}
	return e.fakeEngine.StartContainer(ctx, id)
}

// upgradableEngine is the fake engine with a version that can change.
type upgradableEngine struct {
	*slowEngine
	version string
}

func (e *upgradableEngine) Version(context.Context) (docker.Version, error) {
	return docker.Version{Engine: e.version}, nil
}

// folderBench is a bench with the shared folders a daemon has, on an engine
// that runs the test container against the folders of this machine.
type folderBench struct {
	builder *sandbox.Builder
	engine  *upgradableEngine
	now     time.Time
	shared  []sandbox.SharedFolder
	dirs    []string

	mu sync.Mutex
	// unshared and readOnly are shared folders the engine does not see, and
	// sees without being able to write.
	unshared, readOnly string
	// during runs while the test container does.
	during func(mounts []docker.Mount)
	// log is what the tests run by check have logged.
	log strings.Builder
}

// sharedNames are the places of a bench, the first two of which tasks write to.
var sharedNames = []string{"tasks", "runs", "runner", "tokens", "missions"}

func newFolderBench(t *testing.T) *folderBench {
	t.Helper()

	root := t.TempDir()
	log := &journal{}
	fake := newFakeEngine(log)
	fake.hold(developmentImage, nil)
	b := &folderBench{engine: &upgradableEngine{slowEngine: &slowEngine{fakeEngine: fake}, version: "29.0"}, now: time.Now()}
	for i, name := range sharedNames {
		dir := filepath.Join(root, name)
		b.dirs = append(b.dirs, dir)
		b.shared = append(b.shared, sandbox.SharedFolder{MakeTestFolder: sandbox.FolderIn(dir, 0o700), ReadOnly: i >= 2})
	}
	fake.output = b.run
	b.builder = &sandbox.Builder{
		Engine:           b.engine,
		Records:          &fakeRecorder{log: log},
		Caps:             func() (sandbox.Caps, error) { return sandbox.Caps{CPUs: 1, MemoryBytes: 512 << 20, PIDs: 256}, nil },
		Version:          "dev",
		DevelopmentImage: developmentImage,
		Folders:          b.shared,
		Clock:            func() time.Time { return b.now },
	}
	return b
}

// check is a check, the test it asks for, and the check after it.
func (b *folderBench) check(t *testing.T) error {
	t.Helper()

	_ = b.builder.CheckFolders(t.Context())
	b.builder.TestIfAsked(t.Context(), &b.log)
	return b.builder.CheckFolders(t.Context())
}

// run does what the test container's script does, through its mounts.
func (b *folderBench) run(spec docker.ContainerSpec) (string, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.during != nil {
		b.during(spec.Mounts)
	}

	source := func(target string) (string, docker.Mount) {
		for _, mount := range spec.Mounts {
			if path.Dir(target) == mount.Target {
				return filepath.Join(mount.Source, path.Base(target)), mount
			}
		}
		return "", docker.Mount{}
	}
	var printed strings.Builder
	for pair := range slices.Chunk(spec.Command[2:], 2) {
		file, mount := source(pair[0])
		if b.unshared != "" && strings.HasPrefix(mount.Source, b.unshared+string(filepath.Separator)) {
			continue
		}
		value, err := os.ReadFile(file)
		if err != nil {
			continue
		}
		printed.Write(value)
		answer, mount := source(pair[1])
		if answer == "" || mount.ReadOnly || b.readOnly != "" && strings.HasPrefix(mount.Source, b.readOnly+string(filepath.Separator)) {
			continue
		}
		if err := os.WriteFile(answer, value, 0o600); err != nil {
			return "", err
		}
	}
	return printed.String(), nil
}

// loseImage takes the base image from the engine and answers it.
func (b *folderBench) loseImage() docker.Image {
	b.engine.mu.Lock()
	defer b.engine.mu.Unlock()
	image := b.engine.images[developmentImage]
	delete(b.engine.images, developmentImage)
	return image
}

func (b *folderBench) holdImage(image docker.Image) {
	b.engine.mu.Lock()
	defer b.engine.mu.Unlock()
	b.engine.images[developmentImage] = image
}

func (b *folderBench) started() int { return b.engine.log.count("create container dash-mount-test.") }

// wantClean fails the test when a test container or folder is left.
func (b *folderBench) wantClean(t *testing.T) {
	t.Helper()

	wantNothingLeft(t, b.engine.fakeEngine)
	for _, dir := range b.dirs {
		entries, err := os.ReadDir(dir)
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			t.Fatal(err)
		}
		if len(entries) != 0 {
			t.Errorf("%s holds %v after the test, want nothing", dir, entries)
		}
	}
}
