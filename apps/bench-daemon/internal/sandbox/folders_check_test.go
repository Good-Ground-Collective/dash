package sandbox_test

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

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
	running.Go(func() { h.tests.Run(ctx, nil) })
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

func TestAFailedTestIsLoggedWhenItsKindChanges(t *testing.T) {
	b := newFolderBench(t)
	retest := func(err error) {
		b.engine.createErr = err
		b.now = b.now.Add(10 * time.Minute)
		_ = b.check(t)
	}
	refused := func(name string) error { return fmt.Errorf("refused %s: %w", name, docker.ErrMount) }
	steps := []struct {
		name   string
		err    error
		logged string
	}{
		{name: "a first refusal", err: refused("first"), logged: "refused first"},
		{name: "the same refusal in other words", err: refused("second")},
		{name: "another kind of failure", err: errors.New("no space left on device"), logged: "no space left on device"},
		{name: "a success"},
		{name: "a refusal after a success", err: refused("third"), logged: "refused third"},
	}
	for _, step := range steps {
		b.log.Reset()

		retest(step.err)
		b.builder.ForgetFolders()
		retest(step.err)

		lines := strings.Count(b.log.String(), "\n")
		if step.logged == "" && lines != 0 || step.logged != "" && (lines != 1 || !strings.Contains(b.log.String(), step.logged)) {
			t.Errorf("after %s logged %q, want one line saying %q or none", step.name, b.log.String(), step.logged)
		}
	}
}

func TestATestThatFoundNothingOutOrWasStoppedIsNotLogged(t *testing.T) {
	b := newFolderBench(t)
	b.unshared, b.engine.exitCode = b.dirs[0], 137

	_ = b.check(t)

	if b.log.Len() != 0 {
		t.Errorf("logged %q of a test that found nothing out", b.log.String())
	}

	ctx, stop := context.WithCancel(t.Context())
	b.engine.slowEngine.beforeStart = func(context.Context) error {
		stop()
		return context.Canceled
	}
	b.now = b.now.Add(10 * time.Second)
	_ = b.builder.CheckFolders(t.Context())
	b.builder.TestIfAsked(ctx, &b.log)

	if b.log.Len() != 0 || ctx.Err() == nil {
		t.Errorf("logged %q of a stopped test", b.log.String())
	}
}
