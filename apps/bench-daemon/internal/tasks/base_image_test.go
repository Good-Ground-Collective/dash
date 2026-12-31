package tasks_test

import (
	"context"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

const (
	imageDownloading = "Downloading the image tasks run in, which takes a few minutes"
	imageFailed      = "The image tasks run in cannot be had yet, trying again"
	foldersUntested  = "The bench daemon has not yet checked that the container runtime can see the bench's folders"
)

// testedBench is a container bench whose daemon tests its folders, as a shipped
// one does.
type testedBench struct {
	*containerBench
	check toolchain.SandboxCheck
}

func newTestedBench(t *testing.T) *testedBench {
	t.Helper()

	b := &testedBench{containerBench: newContainerBench(t, done)}
	b.builder.Folders = []sandbox.SharedFolder{{MakeTestFolder: sandbox.FolderIn(filepath.Join(t.TempDir(), "tasks"), 0o700)}}
	b.check = toolchain.SandboxCheck{Engine: b.engine, Folders: b.builder, RunsTasks: true}
	b.supervisor.Sandbox = b.check

	ctx, cancel := context.WithCancel(context.Background())
	var running sync.WaitGroup
	running.Go(func() { b.builder.FolderTests().Run(ctx, nil) })
	t.Cleanup(func() {
		cancel()
		running.Wait()
	})
	return b
}

func (b *testedBench) pulls() int {
	pulls := 0
	for _, event := range b.engine.happened() {
		if strings.HasPrefix(event, "pull ") {
			pulls++
		}
	}
	return pulls
}

// wantHeldBack waits until the bench gives reason, and fails the test unless it
// then polls on without a claim and its sandbox is not ready for that reason.
func (b *testedBench) wantHeldBack(reason string) {
	b.t.Helper()

	waitFor(b.t, "the reason "+reason, func() bool { return b.supervisor.Reason(b.t.Context()) == reason })
	claimed, polled := len(b.link.claimed()), b.link.fetched()
	waitFor(b.t, "more polls", func() bool { return b.link.fetched() >= polled+5 })

	if now := len(b.link.claimed()); now != claimed {
		b.t.Errorf("claimed %d tasks while saying %q, want none", now-claimed, reason)
	}
	probed := b.check.Probe(b.t.Context())
	if probed.Ready || probed.Reason == nil || *probed.Reason != reason {
		b.t.Errorf("Probe() = ready %t, want not ready with %q", probed.Ready, reason)
	}
}

func TestSupervisorFetchesAMissingImageAndTestsTheFoldersBeforeItClaims(t *testing.T) {
	const firstVersion = "29.0"
	cases := map[string]struct {
		heldAtFirst bool
		version     string
	}{
		"an engine without it at the start": {version: firstVersion},
		"an engine that lost it":            {heldAtFirst: true, version: firstVersion},
		"another engine that never had it":  {heldAtFirst: true, version: "30.0"},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			b := newTestedBench(t)
			b.engine.version = firstVersion
			arrive, pass := make(chan struct{}), make(chan struct{})
			b.engine.pulling = func(ctx context.Context) error {
				select {
				case <-arrive:
					return nil
				case <-ctx.Done():
					return ctx.Err()
				}
			}
			b.engine.fails = func(step, name string) bool {
				if step == "start" && isFolderTest(name) && b.pulls() > 0 {
					select {
					case <-pass:
					case <-t.Context().Done():
					}
				}
				return false
			}
			earlier := 0
			if test.heldAtFirst {
				b.server.QueueTask("first")
				b.start()
				b.waitForResult()
				earlier = 1
				b.engine.loseImage(test.version)
			} else {
				b.engine.loseImage(test.version)
				b.start()
			}

			b.wantHeldBack(imageDownloading)
			b.server.QueueTask("next")
			waitFor(t, "the pull", func() bool { return b.pulls() > 0 })
			b.wantHeldBack(imageDownloading)
			if pulls := b.pulls(); pulls != 1 {
				t.Errorf("%d pulls during one download, want 1", pulls)
			}

			close(arrive)
			b.wantHeldBack(foldersUntested)

			close(pass)
			waitFor(t, "the task's result", func() bool { return len(b.server.TaskResults()) > earlier })
		})
	}
}

func TestSupervisorWaitsBeforeItAsksAgainForAnImageItCouldNotGet(t *testing.T) {
	b := newTestedBench(t)
	b.supervisor.Boxing.BaseRetry = time.Hour
	b.engine.loseImage("29.0")
	b.server.QueueTask("waiting")
	b.start()

	b.wantHeldBack(imageFailed)

	if pulls := b.pulls(); pulls != 1 {
		t.Errorf("%d pulls before the wait was over, want 1", pulls)
	}
}

func TestStoppingTheDaemonEndsADownload(t *testing.T) {
	b := newTestedBench(t)
	started, ended := make(chan struct{}), make(chan struct{})
	b.engine.pulling = func(ctx context.Context) error {
		close(started)
		<-ctx.Done()
		close(ended)
		return ctx.Err()
	}
	b.engine.loseImage("29.0")
	stop := b.start()
	<-started

	stop()

	select {
	case <-ended:
	default:
		t.Error("the daemon stopped before its download had")
	}
}
