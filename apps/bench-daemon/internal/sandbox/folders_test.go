package sandbox_test

import (
	"context"
	"errors"
	"fmt"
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
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runnerbundle"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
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
	b.builder.TestIfAsked(t.Context())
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

func TestCheckFoldersPassesWhenEveryFolderIsSeen(t *testing.T) {
	b := newFolderBench(t)

	if err := b.check(t); err != nil {
		t.Fatalf("CheckFolders() = %v, want nil", err)
	}

	if b.started() != 1 {
		t.Errorf("started %d containers, want 1", b.started())
	}
	b.wantClean(t)
}

func TestCheckFoldersFailsWhenOneSharedFolderCannotBeUsed(t *testing.T) {
	for i, name := range sharedNames {
		cases := map[string]func(b *folderBench){
			"not shared": func(b *folderBench) { b.unshared = b.dirs[i] },
		}
		if i < 2 {
			cases["shared read-only"] = func(b *folderBench) { b.readOnly = b.dirs[i] }
		}
		for how, arrange := range cases {
			t.Run(name+" "+how, func(t *testing.T) {
				b := newFolderBench(t)
				arrange(b)

				if err := b.check(t); !errors.Is(err, docker.ErrMount) {
					t.Errorf("CheckFolders() = %v, want ErrMount", err)
				}

				b.wantClean(t)
			})
		}
	}
}

func TestCheckFoldersPassesWhenAFolderTasksOnlyReadIsSharedReadOnly(t *testing.T) {
	for _, i := range []int{2, 3, 4} {
		t.Run(sharedNames[i], func(t *testing.T) {
			b := newFolderBench(t)
			b.readOnly = b.dirs[i]

			if err := b.check(t); err != nil {
				t.Errorf("CheckFolders() = %v, want nil", err)
			}
		})
	}
}

func TestCheckFoldersMountsNewFoldersEachTime(t *testing.T) {
	b := newFolderBench(t)
	var mounted []string
	b.during = func(mounts []docker.Mount) {
		for _, mount := range mounts {
			mounted = append(mounted, mount.Source)
		}
	}

	for range 2 {
		b.builder.ForgetFolders()
		if err := b.check(t); err != nil {
			t.Fatalf("CheckFolders() = %v, want nil", err)
		}
	}

	slices.Sort(mounted)
	if len(slices.Compact(mounted)) != 2*len(sharedNames) {
		t.Errorf("mounted %v, want new folders each time", mounted)
	}
}

// TestCheckFoldersMountsOnlyWhatItsSourceGives has an engine that is not given
// the mailbox root, from which no run in a container is given a folder.
func TestCheckFoldersMountsOnlyWhatItsSourceGives(t *testing.T) {
	b := newFolderBench(t)
	root := t.TempDir()
	state, hooks := filepath.Join(root, "state"), filepath.Join(root, "hooks")
	b.unshared = filepath.Join(root, "mailbox")
	b.builder.Folders = tasks.SharedFolders(
		filepath.Join(state, "tasks"), filepath.Join(state, "runs"), runnerbundle.SharedFolder(state), state, hooks)
	var mounted []string
	b.during = func(mounts []docker.Mount) {
		for _, mount := range mounts {
			mounted = append(mounted, mount.Source)
		}
	}

	if err := b.check(t); err != nil {
		t.Fatalf("CheckFolders() = %v, want nil", err)
	}

	for _, source := range mounted {
		if !strings.HasPrefix(source, state+string(filepath.Separator)) && !strings.HasPrefix(source, hooks+string(filepath.Separator)) {
			t.Errorf("mounted %s, which is under neither folder given", source)
		}
	}
	if len(mounted) != 5 {
		t.Errorf("mounted %v, want one folder of each place", mounted)
	}
}

func TestCheckFoldersReusesAResultForABoundedTime(t *testing.T) {
	cases := map[string]struct {
		unshared bool
		within   time.Duration
	}{
		"seen":   {within: 10 * time.Minute},
		"unseen": {unshared: true, within: time.Minute},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			b := newFolderBench(t)
			if test.unshared {
				b.unshared = b.dirs[0]
			}
			first := b.check(t)

			b.now = b.now.Add(test.within - time.Second)
			again := b.check(t)
			if b.started() != 1 || fmt.Sprint(first) != fmt.Sprint(again) {
				t.Errorf("started %d containers and answered %v then %v, want the one result", b.started(), first, again)
			}

			b.now = b.now.Add(time.Second)
			b.unshared = ""
			if held := b.builder.CheckFolders(t.Context()); fmt.Sprint(held) != fmt.Sprint(first) {
				t.Errorf("CheckFolders() during the retest = %v, want the old result %v", held, first)
			}
			if err := b.check(t); err != nil || b.started() != 2 {
				t.Errorf("CheckFolders() later = %v after %d containers, want nil after 2", err, b.started())
			}
		})
	}
}

func TestCheckFoldersTestsAgain(t *testing.T) {
	cases := map[string]func(t *testing.T, b *folderBench){
		"for another engine": func(_ *testing.T, b *folderBench) { b.engine.version = "30.0" },
		"for another image":  func(_ *testing.T, b *folderBench) { b.engine.hold(developmentImage, nil) },
		"once told to":       func(_ *testing.T, b *folderBench) { b.builder.ForgetFolders() },
		"after a runner is refused for a mount": func(t *testing.T, b *folderBench) {
			stack, err := b.builder.Build(t.Context(), sandbox.Request{TaskID: "task-1", ClaimID: "claim-1", Boxed: true, LocalNetwork: true, Dir: t.TempDir()})
			if err != nil {
				t.Fatal(err)
			}
			b.engine.createErr = fmt.Errorf("refused: %w", docker.ErrMount)
			if _, err := stack.CreateRunner(t.Context(), sandbox.RunnerSpec{Script: "/runner/main.mjs"}); err == nil {
				t.Fatal("CreateRunner() succeeded, want the refusal")
			}
			b.engine.createErr = nil
		},
		"after a task folder's container is refused for a mount": func(t *testing.T, b *folderBench) {
			b.engine.createErr = fmt.Errorf("refused: %w", docker.ErrMount)
			run := sandbox.FolderRun{TaskID: "task-1", ClaimID: "claim-1", Name: "clone", Dir: t.TempDir()}
			if err := b.builder.RunInFolder(t.Context(), run); !errors.Is(err, docker.ErrMount) {
				t.Fatalf("RunInFolder() = %v, want the refusal", err)
			}
			b.engine.createErr = nil
		},
	}
	for name, change := range cases {
		t.Run(name, func(t *testing.T) {
			b := newFolderBench(t)
			if err := b.check(t); err != nil {
				t.Fatal(err)
			}

			change(t, b)

			if err := b.builder.CheckFolders(t.Context()); !errors.Is(err, toolchain.ErrFoldersUntested) {
				t.Errorf("CheckFolders() before the retest = %v, want ErrFoldersUntested", err)
			}
			if err := b.check(t); err != nil || b.started() != 2 {
				t.Errorf("CheckFolders() = %v after %d containers, want nil after 2", err, b.started())
			}
		})
	}
}

func TestCheckFoldersDropsAResultOvertakenDuringTheTest(t *testing.T) {
	cases := map[string]func(b *folderBench){
		"forgotten":      func(b *folderBench) { b.builder.ForgetFolders() },
		"another engine": func(b *folderBench) { b.engine.version = "30.0" },
		"another image":  func(b *folderBench) { b.engine.hold(developmentImage, nil) },
	}
	for name, overtake := range cases {
		t.Run(name, func(t *testing.T) {
			b := newFolderBench(t)
			b.during = func([]docker.Mount) { overtake(b) }

			if err := b.check(t); !errors.Is(err, toolchain.ErrFoldersUntested) {
				t.Errorf("CheckFolders() = %v, want ErrFoldersUntested", err)
			}

			b.during = nil
			if err := b.check(t); err != nil || b.started() != 2 {
				t.Errorf("CheckFolders() afterwards = %v after %d containers, want nil after 2", err, b.started())
			}
			b.wantClean(t)
		})
	}
}

func TestCheckFoldersTellsARefusedMountFromOtherFailures(t *testing.T) {
	cases := map[string]struct {
		err   error
		mount bool
	}{
		"a refused mount": {err: fmt.Errorf("refused: %w", docker.ErrMount), mount: true},
		"another refusal": {err: errors.New("no space left on device")},
		"a slow engine":   {err: context.DeadlineExceeded},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			b := newFolderBench(t)
			b.engine.createErr = test.err

			err := b.check(t)

			if !errors.Is(err, test.err) || errors.Is(err, docker.ErrMount) != test.mount {
				t.Errorf("CheckFolders() = %v, want %v", err, test.err)
			}
			b.wantClean(t)
		})
	}
}

const (
	downloadingReason = "Downloading the image tasks run in, which takes a few minutes"
	failedReason      = "The image tasks run in cannot be had yet, trying again"
)

func TestCheckFoldersSaysWhyThereIsNoBaseImageToTestWith(t *testing.T) {
	cases := map[string]struct {
		arrange func(t *testing.T, b *folderBench)
		reason  string
	}{
		"not yet downloaded": {
			arrange: func(_ *testing.T, b *folderBench) { b.loseImage() },
			reason:  downloadingReason,
		},
		"a download that failed": {
			arrange: func(t *testing.T, b *folderBench) {
				b.loseImage()
				b.engine.pullErrs[developmentImage] = errors.New("no such tag")
				if err := b.builder.EnsureBase(t.Context()); err == nil {
					t.Fatal("EnsureBase() succeeded, want the failure")
				}
			},
			reason: failedReason,
		},
		"none named": {
			arrange: func(_ *testing.T, b *folderBench) { b.builder.DevelopmentImage = "" },
			reason:  sandbox.MessageBaseNotBuilt,
		},
		"gone since the folders were tested": {
			arrange: func(t *testing.T, b *folderBench) {
				if err := errors.Join(b.builder.EnsureBase(t.Context()), b.check(t)); err != nil {
					t.Fatal(err)
				}
				b.loseImage()
			},
			reason: downloadingReason,
		},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			b := newFolderBench(t)
			test.arrange(t, b)
			tested := b.started()

			err := b.check(t)

			var missing *toolchain.MissingImageError
			if !errors.As(err, &missing) || missing.Reason != test.reason || b.started() != tested {
				t.Errorf("CheckFolders() = %v after %d more containers, want %q and none", err, b.started()-tested, test.reason)
			}
			if reason, blocked := b.builder.BaseBlocker(t.Context()); !blocked || reason != test.reason {
				t.Errorf("BaseBlocker() = %q, %t, want %q", reason, blocked, test.reason)
			}
		})
	}
}

// TestCheckFoldersTestsAgainOnceALostImageIsBack brings the same image back, as
// on an engine that was set up again, so its ID does not say that what was found
// of the folders still holds.
func TestCheckFoldersTestsAgainOnceALostImageIsBack(t *testing.T) {
	cases := map[string]func(t *testing.T, b *folderBench){
		"seen missing by a check":    func(t *testing.T, b *folderBench) { _ = b.builder.CheckFolders(t.Context()) },
		"fetched between two checks": func(t *testing.T, b *folderBench) { _ = b.builder.EnsureBase(t.Context()) },
	}
	for name, notice := range cases {
		t.Run(name, func(t *testing.T) {
			b := newFolderBench(t)
			if err := b.check(t); err != nil {
				t.Fatal(err)
			}
			image := b.loseImage()

			notice(t, b)
			b.holdImage(image)

			if err := b.builder.CheckFolders(t.Context()); !errors.Is(err, toolchain.ErrFoldersUntested) {
				t.Errorf("CheckFolders() before the retest = %v, want ErrFoldersUntested", err)
			}
			if err := b.check(t); err != nil || b.started() != 2 {
				t.Errorf("CheckFolders() = %v after %d containers, want nil after 2", err, b.started())
			}
		})
	}
}

func TestALostImageIsToldOfOnce(t *testing.T) {
	b := newFolderBench(t)
	if err := b.check(t); err != nil {
		t.Fatal(err)
	}
	tested := b.builder.FolderTests().Tested()
	<-tested
	b.loseImage()

	_ = b.builder.CheckFolders(t.Context())
	if len(tested) != 1 {
		t.Fatalf("Tested() holds %d, want word of the dropped result", len(tested))
	}
	<-tested

	_ = b.builder.CheckFolders(t.Context())
	if len(tested) != 0 {
		t.Error("Tested() was told again of an image that is still missing")
	}
}

func TestCheckFoldersSaysNothingOfATestItCouldNotJudge(t *testing.T) {
	cases := map[string]func(b *folderBench){
		"a test folder removed under it": func(b *folderBench) {
			b.during = func(mounts []docker.Mount) { _ = os.RemoveAll(mounts[0].Source) }
		},
		"a container killed": func(b *folderBench) {
			b.unshared, b.engine.exitCode = b.dirs[0], 137
		},
		"a container removed": func(b *folderBench) {
			b.engine.startErr = func(string) error { return docker.ErrNotFound }
		},
	}
	for name, arrange := range cases {
		t.Run(name, func(t *testing.T) {
			b := newFolderBench(t)
			arrange(b)

			if err := b.check(t); !errors.Is(err, toolchain.ErrFoldersUntested) {
				t.Errorf("CheckFolders() = %v, want ErrFoldersUntested", err)
			}

			tried := b.started()
			b.now = b.now.Add(9 * time.Second)
			_ = b.check(t)
			if b.started() != tried {
				t.Errorf("tried again after %s, want a wait", 9*time.Second)
			}
			b.now = b.now.Add(time.Second)
			_ = b.check(t)
			if b.started() != tried+1 {
				t.Errorf("started %d containers after the wait, want %d", b.started(), tried+1)
			}
			b.wantClean(t)
		})
	}
}

func TestCheckFoldersSaysWhenATestFolderCannotBeMade(t *testing.T) {
	b := newFolderBench(t)
	if err := os.WriteFile(b.dirs[4], nil, 0o600); err != nil {
		t.Fatal(err)
	}

	if err := b.check(t); !errors.Is(err, toolchain.ErrNoTestFolder) || b.started() != 0 {
		t.Errorf("CheckFolders() = %v after %d containers, want ErrNoTestFolder and none", err, b.started())
	}

	if err := os.Remove(b.dirs[4]); err != nil {
		t.Fatal(err)
	}
	b.now = b.now.Add(10 * time.Second)
	_ = b.check(t)
	if err := b.check(t); err != nil {
		t.Errorf("CheckFolders() once the folder can be made = %v, want nil", err)
	}
}

func TestCheckFoldersGivesATestAtLeastThirtySeconds(t *testing.T) {
	b := newFolderBench(t)
	var allowed time.Duration
	b.engine.slowEngine.beforeStart = func(ctx context.Context) error {
		deadline, _ := ctx.Deadline()
		allowed = time.Until(deadline)
		return nil
	}

	if err := b.check(t); err != nil {
		t.Fatal(err)
	}

	if allowed < 30*time.Second {
		t.Errorf("the test had %s, want at least 30s", allowed)
	}
}

func TestCheckFoldersKeepsAGoodResultWhileASlowRetestRuns(t *testing.T) {
	b := newFolderBench(t)
	if err := b.check(t); err != nil {
		t.Fatal(err)
	}
	b.builder.TestLimit = 50 * time.Millisecond
	b.engine.slowEngine.beforeStart = func(ctx context.Context) error {
		<-ctx.Done()
		return ctx.Err()
	}
	b.now = b.now.Add(10 * time.Minute)

	if err := b.builder.CheckFolders(t.Context()); err != nil {
		t.Errorf("CheckFolders() during the retest = %v, want the good result", err)
	}
	if err := b.check(t); !errors.Is(err, context.DeadlineExceeded) || errors.Is(err, docker.ErrMount) {
		t.Errorf("CheckFolders() after a retest past its limit = %v, want DeadlineExceeded", err)
	}
	b.wantClean(t)
}

// heldUp is a folder bench whose test containers wait to be released, with its
// tests running.
type heldUp struct {
	*folderBench
	starting, release chan struct{}
	tests             sandbox.FolderTests
	// stop ends the tests and waits for them.
	stop func()
}

func newHeldUp(t *testing.T) *heldUp {
	t.Helper()

	h := &heldUp{folderBench: newFolderBench(t), starting: make(chan struct{}, 1), release: make(chan struct{})}
	h.engine.slowEngine.beforeStart = func(ctx context.Context) error {
		h.starting <- struct{}{}
		select {
		case <-h.release:
			return nil
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	h.tests = h.builder.FolderTests()
	ctx, cancel := context.WithCancel(context.Background())
	var running sync.WaitGroup
	running.Go(func() { h.tests.Run(ctx) })
	h.stop = func() {
		cancel()
		running.Wait()
	}
	t.Cleanup(h.stop)
	return h
}

func TestCheckFoldersDoesNotWaitForTheTest(t *testing.T) {
	h := newHeldUp(t)

	for range 3 {
		if err := h.builder.CheckFolders(t.Context()); !errors.Is(err, toolchain.ErrFoldersUntested) {
			t.Fatalf("CheckFolders() while the test runs = %v, want ErrFoldersUntested", err)
		}
	}
	<-h.starting
	close(h.release)
	<-h.tests.Tested()

	if err := h.builder.CheckFolders(t.Context()); err != nil || h.started() != 1 {
		t.Errorf("CheckFolders() after the test = %v after %d containers, want nil after 1", err, h.started())
	}
	h.stop()
	h.wantClean(t)
}

func TestStoppingTheTestsLeavesNothingBehind(t *testing.T) {
	h := newHeldUp(t)
	_ = h.builder.CheckFolders(t.Context())
	<-h.starting

	h.stop()

	h.wantClean(t)
}

func TestCheckFoldersRemovesWhatAKilledTestLeft(t *testing.T) {
	b := newFolderBench(t)
	left := filepath.Join(b.dirs[0], ".mount-test-KILLED")
	task := filepath.Join(b.dirs[0], "task")
	for _, dir := range []string{left, task} {
		if err := os.MkdirAll(filepath.Join(dir, "folder"), 0o700); err != nil {
			t.Fatal(err)
		}
	}

	if err := b.check(t); err != nil {
		t.Fatal(err)
	}

	if _, err := os.Stat(left); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("the old test folder is still there: %v", err)
	}
	if _, err := os.Stat(task); err != nil {
		t.Errorf("a task's folder is gone: %v", err)
	}
}

// sandboxReason is the reason a sandbox check with folders gives for the bench.
func (b *folderBench) sandboxReason(t *testing.T, folders toolchain.BenchFolders) string {
	t.Helper()

	probed := toolchain.SandboxCheck{Engine: onlyDocker{b.engine}, Folders: folders, RunsTasks: true}.Probe(t.Context())
	if probed.Reason == nil {
		return ""
	}
	return *probed.Reason
}

// TestRecordedFoldersAnswerAsTheDaemonDoes compares a process that does not
// test with the daemon.
func TestRecordedFoldersAnswerAsTheDaemonDoes(t *testing.T) {
	cases := map[string]func(t *testing.T, b *folderBench){
		"during the first test": func(t *testing.T, b *folderBench) { _ = b.builder.CheckFolders(t.Context()) },
		"seen":                  func(t *testing.T, b *folderBench) { _ = b.check(t) },
		"unseen": func(t *testing.T, b *folderBench) {
			b.unshared = b.dirs[0]
			_ = b.check(t)
		},
		"another refusal": func(t *testing.T, b *folderBench) {
			b.engine.createErr = errors.New("no space left on device")
			_ = b.check(t)
		},
		"slow": func(t *testing.T, b *folderBench) {
			b.engine.createErr = context.DeadlineExceeded
			_ = b.check(t)
		},
		"gone": func(t *testing.T, b *folderBench) {
			b.engine.createErr = docker.ErrUnavailable
			_ = b.check(t)
		},
		"no image named": func(t *testing.T, b *folderBench) {
			b.builder.DevelopmentImage = ""
			_ = b.check(t)
		},
		"the image lost": func(t *testing.T, b *folderBench) {
			_ = b.check(t)
			b.loseImage()
			_ = b.check(t)
		},
		"the image not to be had": func(t *testing.T, b *folderBench) {
			b.loseImage()
			b.engine.pullErrs[developmentImage] = errors.New("no such tag")
			_ = b.builder.EnsureBase(t.Context())
			_ = b.check(t)
		},
	}
	for name, arrange := range cases {
		t.Run(name, func(t *testing.T) {
			b := newFolderBench(t)
			b.builder.VerdictPath = filepath.Join(t.TempDir(), "folders-check")
			arrange(t, b)
			status := sandbox.RecordedFolders{Builder: &sandbox.Builder{
				Engine: b.engine, Version: b.builder.Version, DevelopmentImage: b.builder.DevelopmentImage, VerdictPath: b.builder.VerdictPath,
			}}

			if got, want := b.sandboxReason(t, status), b.sandboxReason(t, b.builder); got != want {
				t.Errorf("the record gives %q, want %q as the daemon does", got, want)
			}
		})
	}
}

func TestRecordedFoldersOfNothingTheDaemonRecorded(t *testing.T) {
	cases := map[string]struct {
		arrange func(t *testing.T, b *folderBench)
		want    error
	}{
		"no record": {arrange: func(*testing.T, *folderBench) {}, want: toolchain.ErrFoldersUntested},
		"another engine": {
			arrange: func(t *testing.T, b *folderBench) {
				_ = b.check(t)
				b.engine.version = "30.0"
			},
			want: toolchain.ErrFoldersUntested,
		},
		"no image, which status looks for itself": {arrange: func(_ *testing.T, b *folderBench) { b.loseImage() }},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			b := newFolderBench(t)
			b.builder.VerdictPath = filepath.Join(t.TempDir(), "folders-check")
			test.arrange(t, b)

			if err := (sandbox.RecordedFolders{Builder: b.builder}).CheckFolders(t.Context()); !errors.Is(err, test.want) {
				t.Errorf("CheckFolders() = %v, want %v", err, test.want)
			}
		})
	}
}

// onlyDocker is the folder bench's engine as Docker's own, answering a ping.
type onlyDocker struct{ *upgradableEngine }

func (onlyDocker) Ping(context.Context) error { return nil }

func (e onlyDocker) Version(ctx context.Context) (docker.Version, error) {
	version, err := e.upgradableEngine.Version(ctx)
	version.APIVersion, version.MinAPIVersion, version.Components = "1.44", "1.24", []string{"Engine"}
	return version, err
}
