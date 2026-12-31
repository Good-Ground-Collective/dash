package sandbox

import (
	"context"
	"errors"
	"fmt"
	"io"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

const (
	seenFor   = 10 * time.Minute
	failedFor = time.Minute
	// retryAfter is the wait before another try at a test that found nothing
	// out, so that a lasting cause does not start a container on every check.
	retryAfter = 10 * time.Second
	// defaultTestLimit leaves room for the first container of a virtual machine
	// that has just started.
	defaultTestLimit = time.Minute
)

// errUntested stands for a test that could not be judged or was disturbed,
// which says nothing about what a container can see.
var errUntested = errors.New("the test of the bench's folders found nothing out")

// testSubject is what a result was found with. A result for anything else is
// not reused.
type testSubject struct {
	socket, engine, apiVersion, kernel, platform, image string
	forgotten                                           uint64
}

// folderTest is what is remembered of the tests of the shared folders.
type folderTest struct {
	prepare sync.Once
	// wanted asks the running FolderTests for a test, and tested says one has
	// a result, or that the result held was dropped.
	wanted, tested chan struct{}

	// mu guards the fields after it, and the writing of the record.
	mu        sync.Mutex
	forgotten uint64
	at        time.Time
	result    error
	subject   testSubject
	retryAt   time.Time
	// found is the verdict of the last result kept, so that only a failure of
	// another kind is logged.
	found string
}

func (b *Builder) folderTest() *folderTest {
	t := &b.folders
	t.prepare.Do(func() { t.wanted, t.tested = make(chan struct{}, 1), make(chan struct{}, 1) })
	return t
}

// CheckFolders says what the last test of the folders tasks are given found,
// and asks for another when that is too old, without waiting for it. It answers
// docker.ErrMount when a container cannot use them, the engine's error when the
// engine failed the test, and toolchain.ErrFoldersUntested until a test of
// this engine and base image has a result. A result that has only grown old
// stands until the next one is in. While the engine does not hold the base
// image nothing is tested, and a toolchain.MissingImageError says why.
func (b *Builder) CheckFolders(ctx context.Context) error {
	if len(b.Folders) == 0 {
		return nil
	}
	subject, err := b.subjectOnEngine(ctx)
	missing := isMissingImage(err)
	if err != nil && !missing {
		return err
	}

	t := b.folderTest()
	t.mu.Lock()
	defer t.mu.Unlock()
	if missing {
		b.record(subject, err)
		return err
	}
	subject.forgotten = t.forgotten
	found := !t.at.IsZero() && t.subject == subject
	if found && b.now().Sub(t.at) < lifetime(t.result) {
		return t.result
	}

	if !b.now().Before(t.retryAt) {
		signal(t.wanted)
	}
	if found {
		return t.result
	}
	b.record(subject, toolchain.ErrFoldersUntested)
	return toolchain.ErrFoldersUntested
}

// ForgetFolders drops the remembered result, and that of a test now running, so
// that the folders are tested again before the bench counts as ready. Tested
// tells of a result dropped.
func (b *Builder) ForgetFolders() {
	t := b.folderTest()
	t.mu.Lock()
	defer t.mu.Unlock()
	t.forgotten++
	if !t.at.IsZero() {
		t.at = time.Time{}
		signal(t.tested)
	}
}

// FolderTests runs the tests CheckFolders asks of a Builder.
type FolderTests struct{ builder *Builder }

// FolderTests answers what runs the tests of b's folders. Only one may run.
func (b *Builder) FolderTests() FolderTests { return FolderTests{builder: b} }

// Run tests the folders each time a test is asked for, until ctx ends. A test
// cut off by ctx removes its container and folders before Run returns. A
// failure of another kind than the result before it is logged to out with the
// engine's error, unless out is nil.
func (f FolderTests) Run(ctx context.Context, out io.Writer) {
	t := f.builder.folderTest()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.wanted:
			f.builder.testWhenDue(ctx, out)
		}
	}
}

// Tested receives when a test has a new result, or the one held was dropped.
func (f FolderTests) Tested() <-chan struct{} { return f.builder.folderTest().tested }

// testWhenDue tests the folders unless the result held for them is fresh. The
// result is dropped when the folders were forgotten, or the engine or base image
// changed, while the test ran.
func (b *Builder) testWhenDue(ctx context.Context, out io.Writer) {
	started, err := b.subjectWithForgottenCount(ctx)
	if err != nil || b.holdsFreshResult(started) {
		return
	}

	limited, cancel := context.WithTimeout(ctx, b.testLimit())
	defer cancel()
	result := b.testFolders(limited, started.image)
	if ctx.Err() != nil {
		return
	}
	if result != nil && errors.Is(limited.Err(), context.DeadlineExceeded) {
		result = fmt.Errorf("the test of the bench's folders did not end in time: %w", context.DeadlineExceeded)
	}

	ended, err := b.subjectWithForgottenCount(ctx)
	if err != nil || ended != started {
		return
	}
	if b.keepResult(started, result) && out != nil {
		_, _ = fmt.Fprintf(out, "the test of the bench's folders failed: %v\n", result)
	}
}

// keepResult says whether the result it kept is a failure of another kind than
// the one kept before it.
func (b *Builder) keepResult(subject testSubject, result error) (newFailure bool) {
	t := b.folderTest()
	t.mu.Lock()
	defer t.mu.Unlock()
	switch {
	case t.forgotten != subject.forgotten:
		return false
	case errors.Is(result, errUntested):
		t.retryAt = b.now().Add(retryAfter)
		return false
	}
	t.at, t.result, t.subject = b.now(), result, subject
	b.record(subject, result)
	signal(t.tested)

	verdict := verdictOf(result)
	newFailure = result != nil && verdict != t.found
	t.found = verdict
	return newFailure
}

func (b *Builder) holdsFreshResult(subject testSubject) bool {
	t := b.folderTest()
	t.mu.Lock()
	defer t.mu.Unlock()
	return !t.at.IsZero() && t.subject == subject && b.now().Sub(t.at) < lifetime(t.result)
}

// subjectWithForgottenCount is subjectOnEngine with how often the folders have
// been forgotten.
func (b *Builder) subjectWithForgottenCount(ctx context.Context) (testSubject, error) {
	subject, err := b.subjectOnEngine(ctx)
	if err != nil {
		return testSubject{}, err
	}
	t := b.folderTest()
	t.mu.Lock()
	defer t.mu.Unlock()
	subject.forgotten = t.forgotten
	return subject, nil
}

// subjectOnEngine is the engine and base image a test would now be of. Without
// the base image it has no image, and comes with the
// toolchain.MissingImageError that says why.
func (b *Builder) subjectOnEngine(ctx context.Context) (testSubject, error) {
	ref, err := b.baseReference()
	if err != nil {
		return testSubject{}, errBaseNotBuilt
	}
	image, err := b.heldBase(ctx, ref)
	missing := errors.Is(err, docker.ErrNotFound)
	if err != nil && !missing {
		return testSubject{}, fmt.Errorf("look for the image %s: %w", ref, err)
	}
	version, err := b.Engine.Version(ctx)
	if err != nil {
		return testSubject{}, fmt.Errorf("ask the engine its version: %w", err)
	}

	subject := testSubject{
		engine: version.Engine, apiVersion: version.APIVersion, kernel: version.KernelVersion,
		platform: version.Platform, image: image.ID,
	}
	if engine, ok := b.Engine.(interface{ Socket() string }); ok {
		subject.socket = engine.Socket()
	}
	if missing {
		return subject, b.missingBase()
	}
	return subject, nil
}

func isMissingImage(err error) bool {
	var missing *toolchain.MissingImageError
	return errors.As(err, &missing)
}

func (b *Builder) testLimit() time.Duration {
	if b.TestLimit == 0 {
		return defaultTestLimit
	}
	return b.TestLimit
}

func (b *Builder) now() time.Time {
	if b.Clock != nil {
		return b.Clock()
	}
	return time.Now()
}

// lifetime is how long a result is reused before the folders are tested again.
// A folder that could not be made is soon tried again, since the start-up
// clean-up can take away where it was being made.
func lifetime(result error) time.Duration {
	switch {
	case result == nil:
		return seenFor
	case errors.Is(result, toolchain.ErrNoTestFolder):
		return retryAfter
	}
	return failedFor
}

func signal(to chan<- struct{}) {
	select {
	case to <- struct{}{}:
	default:
	}
}
