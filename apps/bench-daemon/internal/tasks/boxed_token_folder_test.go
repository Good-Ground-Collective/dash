package tasks_test

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

// tokenMount waits for the task's runner to be working and answers the mount of
// its token folder.
func (b *containerBench) tokenMount() docker.Mount {
	b.t.Helper()

	waitFor(b.t, "the runner to be sent its start line", func() bool { return b.startLine() != nil })
	mounts := b.engine.runner(b.t).Mounts
	at := slices.IndexFunc(mounts, func(mount docker.Mount) bool { return mount.Target == "/run/dash/token" })
	if at < 0 {
		b.t.Fatalf("mounts = %+v, want one at /run/dash/token", mounts)
	}
	return mounts[at]
}

// wantMountable fails the test when a folder the runner is given, or one above
// it in the temporary folder, cannot be listed by the bench's account, or when
// one comes from the mailbox root.
func (b *containerBench) wantMountable() {
	b.t.Helper()

	temporary := filepath.Clean(os.TempDir()) + string(filepath.Separator)
	for _, mount := range b.engine.runner(b.t).Mounts {
		if mount.Type != docker.BindMount {
			continue
		}
		if mount.Source == b.agentic || strings.HasPrefix(mount.Source, b.agentic+string(filepath.Separator)) {
			b.t.Errorf("mount at %s = %q, want nothing from the mailbox root", mount.Target, mount.Source)
		}
		for dir := mount.Source; strings.HasPrefix(dir, temporary); dir = filepath.Dir(dir) {
			info, err := os.Stat(dir)
			if err != nil {
				b.t.Fatalf("stat of %s, mounted at %s: %v", dir, mount.Target, err)
			}
			if info.IsDir() && info.Mode().Perm()&0o500 != 0o500 {
				b.t.Errorf("mode of %s, mounted at %s or above it, = %v, want it listable", dir, mount.Target, info.Mode().Perm())
			}
		}
	}
}

func TestABoxedRunKeepsItsTokenWhereAContainerEngineCanMountIt(t *testing.T) {
	ends := []struct {
		name string
		end  func(b *containerBench, clock *fakeClock, taskID string)
	}{
		{"released when the owner cancels", func(b *containerBench, _ *fakeClock, taskID string) {
			b.server.RequestTaskCancel(taskID)
		}},
		{"released when the credentials are revoked", func(b *containerBench, clock *fakeClock, taskID string) {
			b.server.RevokeTaskCredentials(taskID)
			clock.advance(time.Hour)
		}},
	}
	for _, tc := range ends {
		t.Run(tc.name, func(t *testing.T) {
			b := newContainerBench(t, untilCancelled)
			clock := &fakeClock{now: time.Now().UTC()}
			b.supervisor.Clock = clock.read
			b.supervisor.TokenCheckEvery = 5 * time.Millisecond
			credentials := agentCredentials()
			credentials.GitHub.ExpiresAt = clock.read().Add(15 * time.Minute)
			id := b.server.QueueAgentTask("Review it", "research", testAgentID, credentials)
			b.start()

			mount := b.tokenMount()
			folder := mount.Source
			tokens := tasks.BoxedTokenFolders(b.supervisor.Boxing.StateDir)
			name := regexp.MustCompile("^" + regexp.QuoteMeta(id) + "-[0-9a-f]{32}$")
			if filepath.Dir(folder) != tokens || !name.MatchString(filepath.Base(folder)) || !mount.ReadOnly {
				t.Errorf("token mount = %+v, want a read-only run folder of %s in %s", mount, id, tokens)
			}
			b.wantMountable()
			token := filepath.Join(folder, "github-token")
			for path, want := range map[string]fs.FileMode{tokens: 0o700, folder: 0o700, token: 0o600} {
				if info, err := os.Stat(path); err != nil || info.Mode().Perm() != want {
					t.Errorf("mode of %s = %v (%v), want %v", path, info, err, want)
				}
			}
			if _, err := os.Lstat(filepath.Join(b.agentic, ".tasks")); !errors.Is(err, fs.ErrNotExist) {
				t.Errorf("stat of .tasks during a boxed run = %v, want none made", err)
			}

			b.server.RotateRunCredentials(id, nextCredentials(clock.read().Add(time.Hour)))
			clock.advance(6 * time.Minute)
			waitFor(t, "the new token", func() bool {
				raw, err := os.ReadFile(token)
				return err == nil && string(raw) == nextGitHubToken
			})

			tc.end(b, clock, id)

			b.waitForResult()
			waitFor(t, "the run's token folder to be removed", func() bool { return gone(folder) })
		})
	}
}

func TestAHostRunOnAContainerBenchKeepsItsTokenOutOfTheBoxedFolder(t *testing.T) {
	b := newContainerBench(t, done)
	b.supervisor.Boxing.OS = "darwin"
	id := b.server.QueueAgentTask("Review it", "research", testAgentID, agentCredentials())
	b.server.PlaceTask(id, "host", "")

	b.start()
	b.waitForResult()

	b.tokenPath(id)
	b.wantUnlistableState()
	tokens := tasks.BoxedTokenFolders(b.supervisor.Boxing.StateDir)
	if _, err := os.Lstat(tokens); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("stat of %s after a host run = %v, want none made", tokens, err)
	}
}
