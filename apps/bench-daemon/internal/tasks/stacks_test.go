package tasks_test

import (
	"context"
	"errors"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// fakeStacks records the stacks a Supervisor asks for and releases.
type fakeStacks struct {
	// err fails each build, and hang keeps one going until its context ends.
	err  error
	hang bool
	// onRelease is called as each stack is released.
	onRelease func()

	mu       sync.Mutex
	requests []sandbox.Request
	built    []*sandbox.Stack
	released []*sandbox.Stack
}

func (f *fakeStacks) Build(ctx context.Context, request sandbox.Request) (*sandbox.Stack, error) {
	f.mu.Lock()
	f.requests = append(f.requests, request)
	f.mu.Unlock()
	if f.hang {
		<-ctx.Done()
		return nil, ctx.Err()
	}
	if f.err != nil {
		return nil, f.err
	}

	stack := &sandbox.Stack{Network: "dash-task-" + request.TaskID}
	f.mu.Lock()
	defer f.mu.Unlock()
	f.built = append(f.built, stack)
	return stack, nil
}

func (f *fakeStacks) Release(ctx context.Context, stack *sandbox.Stack) error {
	if f.onRelease != nil {
		f.onRelease()
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	f.released = append(f.released, stack)
	return ctx.Err()
}

func (f *fakeStacks) Remove(context.Context, string) error { return nil }

func (f *fakeStacks) asked() []sandbox.Request {
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.Clone(f.requests)
}

func (f *fakeStacks) allReleased() bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.built) > 0 && slices.Equal(f.built, f.released)
}

// stackedBench is a bench that builds stacks, and notes a stack released after
// the task's folder was, or after its state ended.
func stackedBench(t *testing.T, behaviour string) (*bench, *fakeStacks) {
	t.Helper()

	b := newBench(t, behaviour)
	stacks := &fakeStacks{}
	stacks.onRelease = func() {
		for _, request := range stacks.asked() {
			if b.workspaces.wasReleased(request.TaskID) {
				t.Errorf("the folder of task %s was released before its stack", request.TaskID)
			}
			if state, _, err := b.supervisor.States.State(request.TaskID); err != nil || state.Ended() {
				t.Errorf("state of task %s = %+v, %v; want it going on until its stack is gone", request.TaskID, state, err)
			}
		}
	}
	b.supervisor.Stacks = stacks
	return b, stacks
}

// holdTheLimit gives the bench limit timers that do not fire until the test
// resets one, and answers each as it is started.
func holdTheLimit(b *bench) <-chan *time.Timer {
	timers := make(chan *time.Timer, 1)
	b.supervisor.LimitTimer = func(time.Duration) *time.Timer {
		timer := time.NewTimer(time.Hour)
		timers <- timer
		return timer
	}
	return timers
}

func TestSupervisorBuildsAStackAndRemovesItHoweverTheTaskEnds(t *testing.T) {
	var limits <-chan *time.Timer
	cases := []struct {
		name, behaviour string
		setup           func(b *bench)
		end             func(b *bench, taskID string, stop func())
	}{
		{"the task is done", "done", nil, nil},
		{"the owner cancels", "wait-for-cancel", nil, func(b *bench, taskID string, _ func()) {
			b.file("start-" + taskID + ".json")
			b.server.RequestTaskCancel(taskID)
		}},
		{"the lease is lost", "wait-for-cancel", nil, func(b *bench, taskID string, _ func()) {
			b.file("start-" + taskID + ".json")
			b.server.ExpireTaskLease(taskID)
		}},
		{"the daemon stops", "wait-for-cancel", nil, func(b *bench, taskID string, stop func()) {
			b.file("start-" + taskID + ".json")
			stop()
		}},
		{"the time limit passes", "wait-for-cancel", func(b *bench) {
			limits = holdTheLimit(b)
		}, func(b *bench, taskID string, _ func()) {
			b.file("start-" + taskID + ".json")
			(<-limits).Reset(0)
		}},
		{"a later step of the preparation fails", "done", func(b *bench) {
			b.supervisor.Runner = failingRunner{}
		}, nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b, stacks := stackedBench(t, tc.behaviour)
			if tc.setup != nil {
				tc.setup(b)
			}
			taskID := b.server.QueueTask("boxed")
			stop := b.start()

			if tc.end != nil {
				tc.end(b, taskID, stop)
			}

			waitFor(t, "the stack to be released", stacks.allReleased)
			waitFor(t, "the workspace release", func() bool { return b.workspaces.wasReleased(taskID) })
		})
	}
}

type failingRunner struct{}

func (failingRunner) Command(context.Context) (string, string, error) {
	return "", "", errors.New("no runner")
}

func TestSupervisorRemovesAChatsStackWhenItSuspendsAndBuildsItAgainOnResume(t *testing.T) {
	b, stacks := stackedBench(t, "idle-then-done")
	taskID := b.server.QueueChat("talk")
	b.start()
	waitFor(t, "the chat to be resumable", func() bool { return b.server.IsResumable(taskID) })
	waitFor(t, "the stack to be released", stacks.allReleased)
	if b.workspaces.wasReleased(taskID) {
		t.Fatal("the chat's folder was released, want it kept")
	}

	b.server.ResumeChat(taskID)
	waitFor(t, "a second stack", func() bool { return len(stacks.asked()) == 2 })

	waitFor(t, "every stack to be released", stacks.allReleased)
	asked := stacks.asked()
	if asked[0].ReusedFolder || !asked[1].ReusedFolder || asked[0].Dir != asked[1].Dir {
		t.Errorf("asked for %+v, want the second to reuse the first's folder", asked)
	}
}

func TestSupervisorTellsTheStackWhatTheTaskIs(t *testing.T) {
	b, stacks := stackedBench(t, "done")
	repository := "Owner/Name"
	b.link.repository = &repository
	taskID := b.server.QueueTask("boxed")
	b.start()

	result := b.waitForResult().Payload

	request := stacks.asked()[0]
	want := sandbox.Request{TaskID: taskID, ClaimID: result.ClaimID, Repository: repository, Dir: request.Dir}
	if diff := cmp.Diff(want, request); diff != "" || request.Dir == "" {
		t.Errorf("request (-want +got):\n%s", diff)
	}
}

func TestSupervisorFailsATaskWhoseStackCannotBeBuilt(t *testing.T) {
	cases := []struct {
		err           error
		code, message string
	}{
		{&sandbox.Error{Code: sandbox.CodeImageFailed, Message: "the image could not be built"}, "sandbox_image_failed", "the image could not be built"},
		{&sandbox.Error{Code: sandbox.CodeServiceUnhealthy, Message: "service db failed its health check"}, "sandbox_service_unhealthy", "service db failed its health check"},
		{&sandbox.Error{Code: sandbox.CodeStackFileInvalid, Message: "invalid stack file: services: Must be a mapping."}, "stack_file_invalid", "invalid stack file: services: Must be a mapping."},
		{errors.New("create the task network: no"), "runner_error", "create the task network: no"},
	}
	for _, tc := range cases {
		t.Run(tc.code, func(t *testing.T) {
			b, stacks := stackedBench(t, "done")
			stacks.err = tc.err
			b.server.QueueTask("boxed")
			b.start()

			failure := b.waitForResult().Payload.Failure

			if failure == nil || failure.Code != tc.code || failure.Message != tc.message {
				t.Errorf("failure = %+v, want %s: %s", failure, tc.code, tc.message)
			}
			if got := b.runner.started(); got != 0 {
				t.Errorf("runner started %d times, want 0", got)
			}
		})
	}
}

func TestSupervisorStopsAStackBeingBuiltWhenTheOwnerCancels(t *testing.T) {
	b, stacks := stackedBench(t, "done")
	stacks.hang = true
	taskID := b.server.QueueTask("boxed")
	b.start()
	waitFor(t, "the build", func() bool { return len(stacks.asked()) == 1 })

	b.server.RequestTaskCancel(taskID)

	if got := b.waitForResult().Payload.Outcome; got != standards.TaskResultV1PayloadOutcomeCancelled {
		t.Errorf("outcome = %q, want cancelled", got)
	}
}

func TestSupervisorStopsAStackBeingBuiltWhenTheTimeLimitPasses(t *testing.T) {
	b, stacks := stackedBench(t, "done")
	stacks.hang = true
	limits := holdTheLimit(b)
	taskID := b.server.QueueTask("boxed")
	b.start()
	waitFor(t, "the build", func() bool { return len(stacks.asked()) == 1 })

	(<-limits).Reset(0)

	failure := b.waitForResult().Payload.Failure
	if failure == nil || failure.Code != "time_limit" {
		t.Errorf("failure = %+v, want time_limit", failure)
	}
	if got := b.runner.started(); got != 0 {
		t.Errorf("runner started %d times, want 0", got)
	}
	waitFor(t, "the workspace release", func() bool { return b.workspaces.wasReleased(taskID) })
}

func TestSupervisorWithoutStacksMakesNoneAndRecordsNone(t *testing.T) {
	b := newBench(t, "wait-for-cancel")
	root := t.TempDir()
	b.supervisor.Workspaces = tasks.NewGitWorkspaces(root, t.TempDir(), nil)
	taskID := b.server.QueueTask("on the host")
	b.start()

	b.file("start-" + taskID + ".json")

	entries, err := (&tasks.Ledger{Path: filepath.Join(root, "ledger.json")}).Entries()
	if err != nil || len(entries) != 1 {
		t.Fatalf("Entries() = %v, %v, want the task's", entries, err)
	}
	if entry := entries[0]; entry.Network != "" || entry.Containers != nil || entry.Image != "" {
		t.Errorf("entry = %+v, want no stack fields", entry)
	}
}

func TestGitWorkspacesRecordAStackAndKeepTheEntryUntilItIsGone(t *testing.T) {
	root := t.TempDir()
	workspaces := tasks.NewGitWorkspaces(root, t.TempDir(), nil)
	ledger := &tasks.Ledger{Path: filepath.Join(root, "ledger.json")}
	if err := workspaces.RecordNetwork("task-1", "net"); err == nil || !strings.Contains(err.Error(), "task-1") {
		t.Errorf("RecordNetwork() of an unknown task = %v, want an error", err)
	}
	dir, err := workspaces.Prepare(t.Context(), standards.TaskAssignedV1{Payload: standards.TaskAssignedV1Payload{TaskID: "task-1"}})
	if err != nil {
		t.Fatalf("Prepare() failed: %v", err)
	}
	for _, record := range []error{
		workspaces.RecordImage("task-1", "image:1"), workspaces.RecordNetwork("task-1", "net"),
		workspaces.RecordContainer("task-1", "db"), workspaces.RecordContainer("task-1", "db"),
	} {
		if record != nil {
			t.Fatalf("recording failed: %v", record)
		}
	}

	released := workspaces.Release(t.Context(), "task-1")

	entries, err := ledger.Entries()
	want := []tasks.LedgerEntry{{TaskID: "task-1", Dir: dir, Network: "net", Containers: []string{"db"}, Image: "image:1"}}
	if diff := cmp.Diff(want, entries); released == nil || err != nil || diff != "" {
		t.Errorf("Release() = %v, entries %v (-want +got):\n%s", released, err, diff)
	}
	if err := workspaces.ForgetStack("task-1"); err != nil {
		t.Fatalf("ForgetStack() failed: %v", err)
	}
	if err := workspaces.Release(t.Context(), "task-1"); err != nil {
		t.Fatalf("Release() once the stack is gone failed: %v", err)
	}
	if entries, err := ledger.Entries(); err != nil || len(entries) != 0 {
		t.Errorf("Entries() = %v, %v, want none", entries, err)
	}
	if err := workspaces.ForgetStack("task-1"); err != nil {
		t.Errorf("ForgetStack() with no entry = %v, want nil", err)
	}
}

func TestGitWorkspacesKeepAChatsStackInTheLedgerUntilItIsGone(t *testing.T) {
	f := newChatFixture(t)
	f.write("unpushed.txt", unpushed)
	for _, record := range []error{
		f.workspaces.RecordImage("task-1", "image:1"), f.workspaces.RecordNetwork("task-1", "net"),
		f.workspaces.RecordContainer("task-1", "db"),
	} {
		if record != nil {
			t.Fatalf("recording failed: %v", record)
		}
	}
	wantStack := func(when string) {
		t.Helper()
		entries := ledgerEntries(t, f.repos.root)
		if len(entries) != 1 || entries[0].Network != "net" || !slices.Equal(entries[0].Containers, []string{"db"}) || entries[0].Image != "image:1" {
			t.Errorf("entries %s = %+v, want the one with its stack", when, entries)
		}
	}

	f.shelve()
	wantStack("once shelved")
	f.prepare("task-1")
	wantStack("once resumed")

	if err := f.workspaces.Release(t.Context(), "task-1"); err == nil || !strings.Contains(err.Error(), "its stack is not") {
		t.Errorf("Release() before the stack is gone = %v, want an error", err)
	}
	f.wantGone()
	wantStack("once released")
	if err := f.workspaces.ForgetStack("task-1"); err != nil {
		t.Fatalf("ForgetStack() failed: %v", err)
	}
	f.release()

	if entries := ledgerEntries(t, f.repos.root); len(entries) != 0 {
		t.Errorf("entries once the stack is gone = %+v, want none", entries)
	}
	if got := f.saved()["unpushed.txt"]; got != unpushed {
		t.Errorf("saved unpushed.txt = %q, want %q", got, unpushed)
	}
}

func TestSupervisorTellsTheStackThatAFolderMadeFromSavedWorkIsReused(t *testing.T) {
	b := newKeptBench(t)
	mission, first, stop := b.rest()
	stop()
	leaveWork(t, first.Dir)
	if err := b.disk.Shelve(t.Context(), mission); err != nil {
		t.Fatal(err)
	}
	stacks := &fakeStacks{}
	b.restarted().Stacks = stacks
	b.start()

	b.server.ResumeChat(mission)
	waitFor(t, "the stack", func() bool { return len(stacks.asked()) == 1 })

	if request := stacks.asked()[0]; !request.ReusedFolder {
		t.Errorf("request = %+v, want a reused folder", request)
	}
}
