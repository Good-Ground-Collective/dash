package tasks_test

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
)

const nextGitHubToken = "next-fake-github-token"

type fakeClock struct {
	mu  sync.Mutex
	now time.Time
}

func (c *fakeClock) read() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

func (c *fakeClock) advance(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.now = c.now.Add(d)
}

// tokenPath is the token file the task's runner was told of, which only the
// runner knows. It fails the test unless the path is in a run folder of the task.
func (b *bench) tokenPath(taskID string) string {
	b.t.Helper()

	env, _ := b.runnerFiles(taskID)
	path := env["FLIGHT_RULES_GITHUB_APP_TOKEN_FILE"]
	folder := filepath.Dir(path)
	name := regexp.MustCompile("^" + regexp.QuoteMeta(taskID) + "-[0-9a-f]{16,}$")
	if filepath.Base(path) != "github-token" || filepath.Dir(folder) != filepath.Join(b.agentic, ".tasks") ||
		!name.MatchString(filepath.Base(folder)) {
		b.t.Fatalf("FLIGHT_RULES_GITHUB_APP_TOKEN_FILE = %q, want the github-token of a run folder of %s", path, taskID)
	}
	return path
}

// runFolders lists the run folders in the task state folder, which it opens up
// for as long as the listing takes.
func (b *bench) runFolders() []os.DirEntry {
	b.t.Helper()

	state := filepath.Join(b.agentic, ".tasks")
	info, err := os.Stat(state)
	if err != nil {
		b.t.Fatal(err)
	}
	if got := info.Mode().Perm(); got != 0o300 {
		b.t.Errorf("mode of the task state folder = %v, want 0300", got)
	}
	if err := os.Chmod(state, 0o700); err != nil {
		b.t.Fatal(err)
	}
	entries, err := os.ReadDir(state)
	if err := errors.Join(err, os.Chmod(state, 0o300)); err != nil {
		b.t.Fatal(err)
	}
	return entries
}

func (b *bench) wantUnlistableState() {
	b.t.Helper()

	if os.Geteuid() == 0 {
		return
	}
	entries, err := os.ReadDir(filepath.Join(b.agentic, ".tasks"))
	if !errors.Is(err, fs.ErrPermission) {
		b.t.Errorf("ReadDir of the task state folder = %v, %v; want a permission error", entries, err)
	}
}

func (b *bench) token(taskID string) string {
	b.t.Helper()

	raw, err := os.ReadFile(b.tokenPath(taskID))
	if err != nil {
		b.t.Fatalf("read the token file: %v", err)
	}
	return string(raw)
}

// newRefreshBench is a bench on a fake clock whose runs get a GitHub token that
// expires lifetime from now.
func newRefreshBench(t *testing.T, behaviour string, lifetime time.Duration) (*bench, *fakeClock, dash.RunCredentials) {
	t.Helper()

	clock := &fakeClock{now: time.Now().UTC()}
	b := newBench(t, behaviour)
	b.supervisor.Clock = clock.read
	b.supervisor.TokenCheckEvery = 5 * time.Millisecond

	credentials := agentCredentials()
	credentials.GitHub.ExpiresAt = clock.read().Add(lifetime)
	return b, clock, credentials
}

func nextCredentials(expiresAt time.Time) dash.RunCredentials {
	credentials := agentCredentials()
	credentials.GitHub = &dash.GitHubCredential{Token: nextGitHubToken, Slug: "fake-app", ExpiresAt: expiresAt}
	return credentials
}

func TestSupervisorRefreshesTheTokenFileBeforeTheTokenExpires(t *testing.T) {
	b, clock, credentials := newRefreshBench(t, "wait-for-cancel", 15*time.Minute)
	taskID := b.server.QueueAgentTask("Review it", "research", testAgentID, credentials)
	b.start()

	info, err := os.Stat(b.tokenPath(taskID))
	if err != nil {
		t.Fatal(err)
	}
	if got := info.Mode().Perm(); got != 0o600 {
		t.Errorf("token file mode = %v, want 0600", got)
	}

	b.server.RotateRunCredentials(taskID, nextCredentials(clock.read().Add(time.Hour)))
	time.Sleep(50 * time.Millisecond)
	if got := b.token(taskID); got != fakeGitHubToken {
		t.Errorf("token with 15 minutes left = %q, want %q", got, fakeGitHubToken)
	}
	if got := b.link.fetchedCredentials(); got != 1 {
		t.Errorf("fetched credentials %d times with 15 minutes left, want 1", got)
	}

	clock.advance(6 * time.Minute)
	waitFor(t, "the new token", func() bool { return b.token(taskID) == nextGitHubToken })

	time.Sleep(50 * time.Millisecond)
	if got := b.link.fetchedCredentials(); got != 2 {
		t.Errorf("fetched credentials %d times once the token lasted an hour, want 2", got)
	}
}

func TestSupervisorTriesAFailedRefreshAgain(t *testing.T) {
	b, clock, credentials := newRefreshBench(t, "wait-for-cancel", 15*time.Minute)
	taskID := b.server.QueueAgentTask("Review it", "research", testAgentID, credentials)
	stop := b.start()
	b.runnerFiles(taskID)

	b.server.RefuseRunCredentials("GITHUB_UNREACHABLE")
	clock.advance(6 * time.Minute)
	waitFor(t, "two failed refreshes", func() bool { return b.link.fetchedCredentials() >= 3 })
	if got := b.token(taskID); got != fakeGitHubToken {
		t.Errorf("token after failed refreshes = %q, want %q", got, fakeGitHubToken)
	}

	b.server.RotateRunCredentials(taskID, nextCredentials(clock.read().Add(time.Hour)))
	b.server.RefuseRunCredentials("")
	waitFor(t, "the new token", func() bool { return b.token(taskID) == nextGitHubToken })
	stop()

	log := b.output.String()
	want := "task " + taskID + ": could not refresh the GitHub token, will try again\n"
	if !strings.Contains(log, want) {
		t.Errorf("log = %q, want it to hold %q", log, want)
	}
	for _, unwanted := range []string{fakeGitHubToken, nextGitHubToken, "GITHUB_UNREACHABLE"} {
		if strings.Contains(log, unwanted) {
			t.Errorf("log = %q, want no %q", log, unwanted)
		}
	}
}

func TestSupervisorStopsRefreshingWhenTheLeaseIsLost(t *testing.T) {
	b, _, credentials := newRefreshBench(t, "wait-for-cancel", 5*time.Minute)
	b.link.leaseLostOnRefresh = true
	taskID := b.server.QueueAgentTask("Review it", "research", testAgentID, credentials)
	b.start()

	waitFor(t, "the refused refresh", func() bool { return b.link.fetchedCredentials() >= 2 })
	time.Sleep(100 * time.Millisecond)

	if got := b.link.fetchedCredentials(); got != 2 {
		t.Errorf("fetched credentials %d times after the lease was lost, want 2", got)
	}
	if got := b.token(taskID); got != fakeGitHubToken {
		t.Errorf("token = %q, want %q", got, fakeGitHubToken)
	}
}

func TestSupervisorMasksARefreshedToken(t *testing.T) {
	cases := []struct {
		behaviour string
		masker    *mailbox.Masker
	}{
		{"leak-refreshed-on-stderr", &mailbox.Masker{}},
		{"leak-refreshed-in-result", &mailbox.Masker{}},
		{"leak-refreshed-in-answer", &mailbox.Masker{}},
		{"leak-refreshed-in-answer", nil},
	}
	for _, tc := range cases {
		t.Run(tc.behaviour, func(t *testing.T) {
			b, clock, credentials := newRefreshBench(t, tc.behaviour, 5*time.Minute)
			b.supervisor.Masker = tc.masker
			taskID := b.server.QueueAgentTask("Review it", "research", testAgentID, credentials)
			b.start()
			b.runnerFiles(taskID)
			b.server.RotateRunCredentials(taskID, nextCredentials(clock.read().Add(time.Hour)))

			got := b.waitForResult().Payload
			var reported string
			if got.Answer != nil {
				reported = *got.Answer
			}
			if got.Failure != nil {
				reported = got.Failure.Message
			}
			if !strings.Contains(reported, "[redacted]") || strings.Contains(reported, nextGitHubToken) {
				t.Errorf("reported %q, want the refreshed token masked", reported)
			}
			if tc.masker == nil {
				return
			}
			replacer := tc.masker.Protect(nil)
			if masked := replacer.Redact(nextGitHubToken); masked != "[redacted]" {
				t.Errorf("the Masker answers %q for the refreshed token, want [redacted]", masked)
			}
		})
	}
}

func TestSupervisorMasksARefreshedTokenSplitAcrossDeltas(t *testing.T) {
	b, clock, credentials := newRefreshBench(t, "leak-refreshed-in-delta", 15*time.Minute)
	chat := b.server.QueueAgentTask("What do you hold?", "chat", testAgentID, credentials)
	b.start()
	b.runnerFiles(chat)

	b.server.RotateRunCredentials(chat, nextCredentials(clock.read().Add(time.Hour)))
	clock.advance(6 * time.Minute)
	waitFor(t, "the end of the streamed text", func() bool {
		return strings.HasSuffix(strings.Join(b.server.ChatDeltas(chat), ""), " now")
	})

	got := strings.Join(b.server.ChatDeltas(chat), "")
	if want := "holding [redacted] now"; got != want {
		t.Errorf("deltas with the refreshed token split between them = %q, want %q", got, want)
	}
}

func TestSupervisorKeepsTheTokenWhenARefreshHoldsNoGitHubIdentity(t *testing.T) {
	b, clock, credentials := newRefreshBench(t, "wait-for-cancel", 15*time.Minute)
	taskID := b.server.QueueAgentTask("Review it", "research", testAgentID, credentials)
	stop := b.start()
	b.runnerFiles(taskID)

	withoutGitHub := agentCredentials()
	withoutGitHub.GitHub = nil
	b.server.RotateRunCredentials(taskID, withoutGitHub)
	clock.advance(6 * time.Minute)
	waitFor(t, "a refresh to be tried more than twice", func() bool { return b.link.fetchedCredentials() >= 4 })
	if got := b.token(taskID); got != fakeGitHubToken {
		t.Errorf("token after answers without a GitHub identity = %q, want %q", got, fakeGitHubToken)
	}
	stop()

	log := b.output.String()
	want := "task " + taskID + ": could not refresh the GitHub token, will try again\n"
	if !strings.Contains(log, want) {
		t.Errorf("log = %q, want it to hold %q", log, want)
	}
}

func TestSupervisorLeavesTheTokenFileWhenARefreshAnswersTheSameToken(t *testing.T) {
	b, _, credentials := newRefreshBench(t, "wait-for-cancel", 5*time.Minute)
	taskID := b.server.QueueAgentTask("Review it", "research", testAgentID, credentials)
	b.start()
	b.runnerFiles(taskID)
	before, err := os.Stat(b.tokenPath(taskID))
	if err != nil {
		t.Fatal(err)
	}

	seen := b.link.fetchedCredentials()
	waitFor(t, "several more refreshes", func() bool { return b.link.fetchedCredentials() >= seen+4 })

	after, err := os.Stat(b.tokenPath(taskID))
	if err != nil {
		t.Fatal(err)
	}
	if !os.SameFile(before, after) || !after.ModTime().Equal(before.ModTime()) {
		t.Errorf("token file after refreshes of the same token was written at %v, want the file written at %v left in place",
			after.ModTime(), before.ModTime())
	}
}

func TestSupervisorWritesANewTokenAgainAfterAFailedWrite(t *testing.T) {
	b, clock, credentials := newRefreshBench(t, "wait-for-cancel", 15*time.Minute)
	taskID := b.server.QueueAgentTask("Review it", "research", testAgentID, credentials)
	b.start()
	b.runnerFiles(taskID)
	if err := os.Remove(b.tokenPath(taskID)); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(b.tokenPath(taskID), "in-the-way"), 0o700); err != nil {
		t.Fatal(err)
	}

	b.server.RotateRunCredentials(taskID, nextCredentials(clock.read().Add(time.Hour)))
	clock.advance(6 * time.Minute)
	waitFor(t, "two failed writes", func() bool { return b.link.fetchedCredentials() >= 3 })
	if err := os.RemoveAll(b.tokenPath(taskID)); err != nil {
		t.Fatal(err)
	}

	waitFor(t, "the new token", func() bool {
		raw, err := os.ReadFile(b.tokenPath(taskID))
		return err == nil && string(raw) == nextGitHubToken
	})
}

func TestSupervisorRemovesTheTokenFileOnEveryEnding(t *testing.T) {
	reported := func(b *bench, _ string, _ func()) { b.waitForResult() }
	cases := []struct {
		name      string
		behaviour string
		kind      string
		arrange   func(*bench)
		end       func(b *bench, taskID string, stop func())
	}{
		{"done", "done", "research", nil, reported},
		{"failed", "failed", "research", nil, reported},
		{"cancelled", "wait-for-cancel", "research", nil, func(b *bench, taskID string, _ func()) {
			b.runnerFiles(taskID)
			b.server.RequestTaskCancel(taskID)
			b.waitForResult()
		}},
		{"timed out", "wait-for-cancel", "research", func(b *bench) {
			b.supervisor.TimeLimit = 500 * time.Millisecond
			b.supervisor.LimitGrace = 10 * time.Millisecond
		}, reported},
		{"idle exit", "idle-exit", "chat", nil, func(b *bench, taskID string, _ func()) {
			waitFor(b.t, "the chat to be reported resumable", func() bool { return b.server.IsResumable(taskID) })
		}},
		{"lease lost", "wait-for-cancel", "research", nil, func(b *bench, taskID string, _ func()) {
			b.runnerFiles(taskID)
			b.server.ExpireTaskLease(taskID)
			waitFor(b.t, "the workspace release", func() bool { return b.workspaces.wasReleased(taskID) })
		}},
		{"daemon stopped", "wait-for-cancel", "research", nil, func(b *bench, taskID string, stop func()) {
			b.runnerFiles(taskID)
			stop()
		}},
		{"the runner does not start", "done", "research", func(b *bench) {
			b.supervisor.Runner = missingRunner{}
		}, reported},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBench(t, tc.behaviour)
			if tc.arrange != nil {
				tc.arrange(b)
			}
			taskID := b.server.QueueAgentTask("Review it", tc.kind, testAgentID, agentCredentials())
			stop := b.start()

			tc.end(b, taskID, stop)

			if left := b.runFolders(); len(left) != 0 {
				t.Errorf("run folders after the run ended = %v, want none", left)
			}
			b.wantUnlistableState()
		})
	}
}

type missingRunner struct{}

func (missingRunner) Command(context.Context) (string, string, error) {
	return "/nonexistent/node", "runner", nil
}

func TestSupervisorKeepsRunsAtOnceApart(t *testing.T) {
	b, clock, credentials := newRefreshBench(t, "wait-for-cancel", 15*time.Minute)
	first := b.server.QueueAgentTask("Review it", "research", testAgentID, credentials)
	second := b.server.QueueAgentTask("Review that", "research", testAgentID, credentials)
	b.start()
	firstPath, secondPath := b.tokenPath(first), b.tokenPath(second)
	b.wantUnlistableState()

	b.server.RequestTaskCancel(first)
	waitFor(t, "the first run's folder to be removed", func() bool {
		_, err := os.Stat(filepath.Dir(firstPath))
		return errors.Is(err, fs.ErrNotExist)
	})
	b.server.RotateRunCredentials(second, nextCredentials(clock.read().Add(time.Hour)))
	clock.advance(6 * time.Minute)

	waitFor(t, "the second run's new token", func() bool {
		raw, err := os.ReadFile(secondPath)
		return err == nil && string(raw) == nextGitHubToken
	})
	b.wantUnlistableState()
}

func TestSupervisorRemovesTokenFilesAnEarlierRunLeft(t *testing.T) {
	b := newBench(t, "done")
	state := filepath.Join(b.agentic, ".tasks")
	var left []string
	for _, name := range []string{"task-old-layout", "task-left-0123456789abcdef0123456789abcdef"} {
		path := filepath.Join(state, name, "github-token")
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(fakeGitHubToken), 0o600); err != nil {
			t.Fatal(err)
		}
		left = append(left, path)
	}
	if err := os.Chmod(state, 0o300); err != nil {
		t.Fatal(err)
	}
	b.start()

	waitFor(t, "the leftover token files to be removed", func() bool {
		for _, path := range left {
			if _, err := os.Stat(path); !errors.Is(err, fs.ErrNotExist) {
				return false
			}
		}
		return true
	})
}
