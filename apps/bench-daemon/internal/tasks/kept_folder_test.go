package tasks_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

const unpushed = "unpushed work"

// switchedEnv answers the environment it wraps until it is broken.
type switchedEnv struct {
	tasks.EnvSource

	mu     sync.Mutex
	broken error
}

func (e *switchedEnv) set(broken error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.broken = broken
}

func (e *switchedEnv) Environment(ctx context.Context) (tasks.Environment, error) {
	e.mu.Lock()
	broken := e.broken
	e.mu.Unlock()
	if broken != nil {
		return tasks.Environment{}, broken
	}
	return e.EnvSource.Environment(ctx)
}

// stepHook runs the function armed for a step of preparing a run, once.
type stepHook struct {
	next atomic.Pointer[func(context.Context) error]
}

func (h *stepHook) arm(step func(context.Context) error) { h.next.Store(&step) }

func (h *stepHook) run(ctx context.Context) error {
	if step := h.next.Swap(nil); step != nil {
		return (*step)(ctx)
	}
	return nil
}

// hookedCheck is a git check that runs what is armed only when a run is being
// prepared. The checks between claims are given the supervisor's own context,
// whose end is polls, and pass.
type hookedCheck struct {
	hook  stepHook
	polls func() <-chan struct{}
}

func (c *hookedCheck) Blocker(ctx context.Context) (string, bool) {
	if ctx.Done() != c.polls() {
		_ = c.hook.run(ctx)
	}
	return "", false
}

// hookedRunner runs what is armed after the folder is made and before the
// runner starts.
type hookedRunner struct {
	*helperRunner
	hook stepHook
}

func (r *hookedRunner) Command(ctx context.Context) (string, string, error) {
	if err := r.hook.run(ctx); err != nil {
		return "", "", err
	}
	return r.helperRunner.Command(ctx)
}

// keptBench is a mission bench whose folders are real worktrees.
type keptBench struct {
	*bench
	repos *repos
	disk  *tasks.GitWorkspaces
	env   *switchedEnv
	check *hookedCheck
	step  *hookedRunner
}

// fail makes every later fetch of credentials fail with err, or none when nil.
func (l *failingCredentials) fail(err error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.always = err
}

func newKeptBench(t *testing.T) *keptBench {
	t.Helper()

	r := newRepos(t)
	r.record("session-0", "owner/repo", r.clone)
	b, _ := newMissionBench(t, "idle-lives")
	kept := &keptBench{
		bench: b,
		repos: r,
		disk:  r.workspaces(gitHubURL),
		env:   &switchedEnv{EnvSource: b.supervisor.Env},
		check: &hookedCheck{polls: func() <-chan struct{} { return b.stopped }},
		step:  &hookedRunner{helperRunner: b.runner},
	}
	b.link.repository = ptr("owner/repo")
	b.supervisor.Workspaces = kept.disk
	b.supervisor.Env = kept.env
	b.supervisor.GitVersion = kept.check
	b.supervisor.Runner = kept.step
	return kept
}

// restarted is a new daemon over what the stopped one left on disk and in Dash.
func (b *keptBench) restarted() *tasks.Supervisor {
	old := b.supervisor
	b.disk = b.repos.workspaces(gitHubURL)
	b.supervisor = &tasks.Supervisor{
		Link:        old.Link,
		Runner:      old.Runner,
		Workspaces:  b.disk,
		States:      old.States,
		Out:         old.Out,
		Plugins:     old.Plugins,
		Env:         old.Env,
		Environ:     old.Environ,
		GitVersion:  old.GitVersion,
		PollEvery:   old.PollEvery,
		MessagePoll: old.MessagePoll,
		LeaseEvery:  old.LeaseEvery,
		CancelGrace: old.CancelGrace,
		ResultRetry: 5 * time.Millisecond,
		RefusedPoll: old.RefusedPoll,
		LimitGrace:  old.LimitGrace,
	}
	return b.supervisor
}

func (b *keptBench) entry(taskID string) (tasks.LedgerEntry, bool) {
	b.t.Helper()

	chats, err := b.disk.Sessions(b.t.Context())
	if err != nil {
		b.t.Fatalf("Sessions() failed: %v", err)
	}
	for _, chat := range chats {
		if chat.TaskID == taskID {
			return chat, true
		}
	}
	return tasks.LedgerEntry{}, false
}

func (b *keptBench) said(what string) {
	b.t.Helper()
	waitFor(b.t, what, func() bool { return strings.Contains(b.output.String(), what) })
}

func (b *keptBench) write(dir string) {
	b.t.Helper()
	if err := os.WriteFile(filepath.Join(dir, "unpushed.txt"), []byte(unpushed), 0o600); err != nil {
		b.t.Fatal(err)
	}
}

func (b *keptBench) wantWork(dir string) {
	b.t.Helper()
	if got, err := os.ReadFile(filepath.Join(dir, "unpushed.txt")); err != nil || string(got) != unpushed {
		b.t.Errorf("the file in the folder = %q, %v; want %q", got, err, unpushed)
	}
}

// lived waits for the mission's runner to have started its life-th life.
func (b *keptBench) lived(mission string, life int) {
	b.t.Helper()
	marker := filepath.Join(b.out, fmt.Sprintf("life-%s-%d", mission, life))
	waitFor(b.t, marker, func() bool {
		_, err := os.Stat(marker)
		return err == nil
	})
}

// rest queues a mission, lets its first life go idle and leaves work in its
// folder.
func (b *keptBench) rest() (mission string, entry tasks.LedgerEntry, stop func()) {
	b.t.Helper()

	mission = b.server.QueueMission("Run the epic.", epicMission(1))
	stop = b.start()
	waitFor(b.t, "the mission to be reported resumable", func() bool { return b.server.IsResumable(mission) })
	entry, ok := b.entry(mission)
	if !ok {
		b.t.Fatal("the resumable mission has no ledger entry")
	}
	b.write(entry.Dir)
	return mission, entry, stop
}

// wantResumed waits for the mission's second life and checks it has the folder
// and the work of the first.
func (b *keptBench) wantResumed(mission string, first tasks.LedgerEntry) {
	b.t.Helper()

	b.lived(mission, 2)
	waitFor(b.t, "the mission to be resumable again", func() bool { return b.server.IsResumable(mission) })
	got, ok := b.entry(mission)
	if !ok || got.Dir != first.Dir || got.SessionID != first.SessionID {
		b.t.Errorf("entry after the resume = %+v, %v; want the folder and session of %+v", got, ok, first)
	}
	b.wantWork(first.Dir)
}

func (b *keptBench) expire(mission string) func(context.Context) error {
	return func(ctx context.Context) error {
		b.server.ExpireTaskLease(mission)
		<-ctx.Done()
		return ctx.Err()
	}
}

// startAgain starts a new daemon once the stopped one's runs have ended, with
// the mission offered again if its lease ran out.
func (b *keptBench) startAgain(mission string) {
	b.server.ExpireTaskLease(mission)
	b.server.RequeueLapsedMission(mission)
	b.restarted()
	b.start()
}

func TestSupervisorKeepsAResumedMissionsFolderUntilDashTakesItsResult(t *testing.T) {
	const stoppedEarly = "stopped before the runner started"

	cases := []struct {
		name        string
		resultRetry time.Duration
		keep        func(b *keptBench, mission string, stop func())
	}{
		{"the lease is lost during the git check", 5 * time.Millisecond, func(b *keptBench, mission string, stop func()) {
			b.check.hook.arm(b.expire(mission))
			b.server.ResumeChat(mission)
			b.said(stoppedEarly)
			stop()
			b.startAgain(mission)
		}},
		{"the lease is lost while credentials are retried", 5 * time.Millisecond, func(b *keptBench, mission string, stop func()) {
			link := b.link.Link.(*failingCredentials)
			link.fail(status(502))
			asked := link.times()
			b.server.ResumeChat(mission)
			waitFor(b.t, "a failed ask for credentials", func() bool { return link.times() > asked })
			b.server.ExpireTaskLease(mission)
			b.said(stoppedEarly)
			stop()
			link.fail(nil)
			b.startAgain(mission)
		}},
		{"a toolchain failure cannot be delivered", 5 * time.Millisecond, func(b *keptBench, mission string, stop func()) {
			b.env.set(errors.New("claude is missing"))
			b.link.mu.Lock()
			b.link.resultFailures = 5
			b.link.mu.Unlock()
			b.server.ResumeChat(mission)
			b.said("could not report the result")
			stop()
			b.env.set(nil)
			b.startAgain(mission)
		}},
		{"the daemon stops between report retries", time.Hour, func(b *keptBench, mission string, stop func()) {
			b.env.set(errors.New("claude is missing"))
			b.link.mu.Lock()
			b.link.resultFailures = 5
			b.link.mu.Unlock()
			b.server.ResumeChat(mission)
			b.said("claimed")
			waitFor(b.t, "a failed report", func() bool {
				b.link.mu.Lock()
				defer b.link.mu.Unlock()
				return b.link.resultFailures < 5
			})
			stop()
			b.env.set(nil)
			b.restarted()
			b.start()
			waitFor(b.t, "the held mission to be reported resumable", func() bool { return b.server.IsResumable(mission) })
			b.server.ResumeChat(mission)
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newKeptBench(t)
			b.link.Link = &failingCredentials{Link: b.link.Link}
			b.supervisor.CredentialsRetry = time.Hour
			b.supervisor.ResultRetry = tc.resultRetry
			mission, first, stop := b.rest()

			tc.keep(b, mission, stop)

			b.wantResumed(mission, first)
		})
	}
}

func TestSupervisorRemovesAKeptFolderOnceTheChatIsNoLongerOpen(t *testing.T) {
	cases := []struct {
		name string
		// arm sets up the failure before the claim, and finish waits until it
		// is time to stop the daemon.
		arm    func(b *keptBench, mission string) (reached <-chan struct{})
		finish func(b *keptBench, reached <-chan struct{})
	}{
		{
			name: "the lease is lost",
			arm: func(b *keptBench, mission string) <-chan struct{} {
				b.step.hook.arm(b.expire(mission))
				return nil
			},
			finish: func(b *keptBench, _ <-chan struct{}) { b.said("stopped before the runner started") },
		},
		{
			name: "the result cannot be delivered",
			arm: func(b *keptBench, _ string) <-chan struct{} {
				b.link.mu.Lock()
				defer b.link.mu.Unlock()
				b.link.resultFailures = 5
				b.step.hook.arm(func(context.Context) error { return errors.New("node is missing") })
				return nil
			},
			finish: func(b *keptBench, _ <-chan struct{}) { b.said("could not report the result") },
		},
		{
			name: "the daemon stops",
			arm: func(b *keptBench, _ string) <-chan struct{} {
				reached := make(chan struct{})
				b.step.hook.arm(func(ctx context.Context) error {
					close(reached)
					<-ctx.Done()
					return ctx.Err()
				})
				return reached
			},
			finish: func(_ *keptBench, reached <-chan struct{}) { <-reached },
		},
	}
	for _, tc := range cases {
		for _, resumed := range []bool{true, false} {
			name := tc.name + " in the first life"
			if resumed {
				name = tc.name + " of a resumed chat"
			}
			t.Run(name, func(t *testing.T) {
				b := newKeptBench(t)
				var mission string
				var before tasks.LedgerEntry
				var stop func()
				if resumed {
					mission, before, stop = b.rest()
					if err := b.disk.Remember(t.Context(), mission, tasks.Session{CostUSD: 1.5, Turns: 7, Seq: 40}); err != nil {
						t.Fatal(err)
					}
					before, _ = b.entry(mission)
					reached := tc.arm(b, mission)
					b.server.ResumeChat(mission)
					tc.finish(b, reached)
				} else {
					mission = b.server.QueueMission("Run the epic.", epicMission(1))
					reached := tc.arm(b, mission)
					stop = b.start()
					tc.finish(b, reached)
				}
				stop()

				kept, ok := b.entry(mission)
				if !ok || kept.State != "resumable" || !kept.UpdatedAt.After(before.UpdatedAt) {
					t.Fatalf("entry = %+v, %v; want it kept as resumable, with the time", kept, ok)
				}
				if kept.ClaimID == "" || kept.ClaimID == before.ClaimID {
					t.Errorf("kept claim = %q, want the claim it was last held under", kept.ClaimID)
				}
				if resumed {
					ignore := cmpopts.IgnoreFields(tasks.LedgerEntry{}, "ClaimID", "UpdatedAt")
					if diff := cmp.Diff(before, kept, ignore); diff != "" {
						t.Errorf("kept entry differs (-before +kept):\n%s", diff)
					}
					b.wantWork(kept.Dir)
				}
				if _, err := os.Stat(kept.Dir); err != nil {
					t.Fatalf("the kept folder: %v", err)
				}

				b.server.EndChat(mission)
				b.restarted()
				b.start()

				waitFor(t, "the folder and entry to be removed", func() bool {
					_, held := b.entry(mission)
					_, err := os.Stat(kept.Dir)
					return !held && errors.Is(err, os.ErrNotExist)
				})
			})
		}
	}
}

func TestSupervisorRemovesAnEndedChatsFolderItself(t *testing.T) {
	b := newKeptBench(t)
	b.server.HideOpenChats(true)
	b.step.hook.arm(func(context.Context) error { return errors.New("node is missing") })
	chat := b.server.QueuePersonalTask("Hello?", "chat", personalCredentials())
	var dir atomic.Value
	b.link.beforeResult = func() {
		if entry, ok := b.entry(chat); ok {
			dir.Store(entry.Dir)
		}
	}
	b.start()

	if got := b.waitForResult().Payload; got.Failure == nil || got.Failure.Code != "runner_error" {
		t.Fatalf("result = %q %+v, want failed runner_error", got.Outcome, got.Failure)
	}

	folder, _ := dir.Load().(string)
	if folder == "" {
		t.Fatal("the failed chat had no folder")
	}
	waitFor(t, "the folder and entry to be removed", func() bool {
		_, held := b.entry(chat)
		_, err := os.Stat(folder)
		return !held && errors.Is(err, os.ErrNotExist)
	})
}

func TestSupervisorRecordsTheNewClaimOfAKeptChatWithNoSession(t *testing.T) {
	b := newKeptBench(t)
	mission := b.server.QueueMission("Run the epic.", epicMission(1))
	b.step.hook.arm(b.expire(mission))
	b.start()
	b.said("stopped before the runner started")
	waitFor(t, "the entry to be kept", func() bool {
		entry, ok := b.entry(mission)
		return ok && entry.State == "resumable"
	})
	first, _ := b.entry(mission)
	b.write(first.Dir)

	var during atomic.Value
	b.check.hook.arm(func(context.Context) error {
		entry, _ := b.entry(mission)
		during.Store(entry.ClaimID)
		return nil
	})
	b.server.RequeueLapsedMission(mission)
	b.lived(mission, 1)

	if claim, _ := during.Load().(string); claim == "" || claim == first.ClaimID {
		t.Errorf("claim in the ledger while preparing = %q, want the new one and not %q", claim, first.ClaimID)
	}
	b.wantWork(first.Dir)
}

func TestSupervisorKeepsAHeldChatsFolderWhenDashDoesNotTakeItsFailure(t *testing.T) {
	b := newKeptBench(t)
	mission, first, stop := b.rest()
	reached := make(chan struct{})
	b.step.hook.arm(func(ctx context.Context) error {
		close(reached)
		<-ctx.Done()
		return ctx.Err()
	})
	b.server.ResumeChat(mission)
	<-reached
	stop()
	if err := b.disk.Remember(t.Context(), mission, tasks.Session{ClaimID: "another-claim"}); err != nil {
		t.Fatal(err)
	}
	b.link.resultFailures = 5

	b.restarted()
	stopSecond := b.start()
	b.said("could not report the result")
	stopSecond()
	b.startAgain(mission)

	b.wantResumed(mission, first)
}

func TestSupervisorIsHeardAfterPreparingAMissionWasInterruptedTwice(t *testing.T) {
	b := newKeptBench(t)
	mission := b.server.QueueMission("Run the epic.", epicMission(1))
	var stop func()
	for interruption := range 2 {
		reached := make(chan struct{})
		b.step.hook.arm(func(ctx context.Context) error {
			close(reached)
			<-ctx.Done()
			return ctx.Err()
		})
		if interruption == 0 {
			stop = b.start()
		} else {
			b.server.ResumeChat(mission)
		}
		<-reached
		stop()
		b.restarted()
		stop = b.start()
		waitFor(t, "the interrupted mission to be reported resumable", func() bool { return b.server.IsResumable(mission) })
	}
	before := len(b.updates())

	b.server.ResumeChat(mission)
	b.lived(mission, 1)
	waitFor(t, "the idle mission to be resumable", func() bool { return b.server.IsResumable(mission) })

	type applied struct{ State, SessionID string }
	var got []applied
	for _, update := range b.updates()[before:] {
		session := ""
		if update.Payload.SessionID != nil {
			session = *update.Payload.SessionID
		}
		got = append(got, applied{string(update.Payload.State), session})
	}
	want := []applied{{"running", "session-1"}, {"resumable", "session-1"}}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("updates Dash applied (-want +got):\n%s", diff)
	}
}
