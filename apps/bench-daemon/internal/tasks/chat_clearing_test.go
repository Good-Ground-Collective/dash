package tasks_test

import (
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// removals is what removing the containers of a task does until recovered: wait
// for ctx to end, or fail at once when away is set. It notes each task asked for.
type removals struct {
	away      bool
	recovered chan struct{}
	once      sync.Once

	mu    sync.Mutex
	asked []string
}

func newRemovals() *removals { return &removals{recovered: make(chan struct{})} }

func (r *removals) recover() { r.once.Do(func() { close(r.recovered) }) }

func (r *removals) pass(ctx context.Context, taskID string) error {
	r.mu.Lock()
	r.asked = append(r.asked, taskID)
	r.mu.Unlock()
	if r.away {
		select {
		case <-r.recovered:
			return nil
		default:
			return &docker.Error{Op: "list containers", Message: "no container engine is listening"}
		}
	}
	select {
	case <-r.recovered:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (r *removals) count(taskID string) int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return len(slices.DeleteFunc(slices.Clone(r.asked), func(asked string) bool { return asked != taskID }))
}

type removingStacks struct {
	*askedStacks
	remove func(ctx context.Context, taskID string) error
}

func (s removingStacks) Remove(ctx context.Context, taskID string) error {
	return s.remove(ctx, taskID)
}

type removingBoxes struct {
	*sandbox.Builder
	removals *removals
}

func (b removingBoxes) Remove(ctx context.Context, taskID string) error {
	if err := b.removals.pass(ctx, taskID); err != nil {
		return err
	}
	return b.Builder.Remove(ctx, taskID)
}

// RunInFolder answers that the folder holds nothing to save.
func (b removingBoxes) RunInFolder(ctx context.Context, run sandbox.FolderRun) error {
	if err := b.removals.pass(ctx, run.TaskID); err != nil {
		return err
	}
	_, err := io.WriteString(run.Output, "clean\n")
	return err
}

// leaveFolder is a folder of a boxed task that the ledger names a container for.
func (b *containerBench) leaveFolder(entry tasks.LedgerEntry) (dir string) {
	b.t.Helper()

	entry.Boxed = true
	entry.Containers = []string{"dash-task-" + entry.TaskID + ".task.runner"}
	entry.Dir = filepath.Join(b.workspaces.Root, entry.TaskID+".boxed-x")
	seedChat(b.t, b.workspaces.Root, entry)
	return entry.Dir
}

func (b *containerBench) leaveChat(taskID, claimID string, age time.Duration) (dir string) {
	b.t.Helper()
	return b.leaveFolder(tasks.LedgerEntry{
		TaskID: taskID, Kind: "chat", ClaimID: claimID, SessionID: "session-kept", State: "resumable", UpdatedAt: time.Now().Add(-age).UTC(),
	})
}

func (b *containerBench) wantClear(dirs ...string) {
	b.t.Helper()
	waitFor(b.t, "every folder and entry removed", func() bool {
		return !slices.ContainsFunc(dirs, func(dir string) bool { return !gone(dir) }) && len(ledgerEntries(b.t, b.workspaces.Root)) == 0
	})
}

func TestAStartPollsAndKeepsExpiredChatsWhateverTheEngineDoes(t *testing.T) {
	cases := []struct {
		name              string
		away, sweepPasses bool
	}{
		{name: "it never answers"},
		{name: "it stops answering after the sweep", sweepPasses: true},
		{name: "there is none", away: true},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			b := newContainerBench(t, done)
			engine := newRemovals()
			engine.away = test.away
			b.workspaces.Boxes = removingBoxes{Builder: b.builder, removals: engine}
			stacks := removingStacks{askedStacks: b.stacks, remove: func(ctx context.Context, taskID string) error {
				if err := engine.pass(ctx, taskID); err != nil {
					return err
				}
				return b.builder.Remove(ctx, taskID)
			}}
			if test.sweepPasses {
				if _, err := b.supervisor.States.OpenBoxed("task-state"); err != nil {
					t.Fatal(err)
				}
				stacks.remove = func(ctx context.Context, taskID string) error {
					if taskID == "task-state" {
						return engine.pass(ctx, taskID)
					}
					return nil
				}
			}
			b.supervisor.Stacks = stacks
			b.supervisor.Boxing.Cleaner = &cleaner{}
			b.supervisor.Boxing.SweepLimit = 20 * time.Millisecond
			b.supervisor.SweepRetry = time.Millisecond
			clock := &movingClock{}
			b.supervisor.Clock = clock.now

			b.server.SetCapacity(6)
			var chats, dirs []string
			for range 5 {
				id := b.server.QueueChat("older")
				if _, err := b.link.Link.ClaimTask(t.Context(), id); err != nil {
					t.Fatal(err)
				}
				chats = append(chats, id)
				dirs = append(dirs, b.leaveChat(id, "claim-"+id, eightDays))
			}
			if !test.sweepPasses {
				held := b.server.QueueTask("held")
				if _, err := b.link.Link.ClaimTask(t.Context(), held); err != nil {
					t.Fatal(err)
				}
				for _, id := range []string{held, "left-1", "left-2"} {
					dirs = append(dirs, b.leaveFolder(tasks.LedgerEntry{TaskID: id}))
				}
			}
			b.start()
			t.Cleanup(engine.recover)

			waitFor(t, "every chat reported resumable", func() bool {
				return !slices.ContainsFunc(chats, func(id string) bool { return !b.server.IsResumable(id) })
			})
			polls := b.link.fetched()
			waitFor(t, "more polls", func() bool { return b.link.fetched() > polls+3 })
			for _, dir := range dirs {
				if gone(dir) {
					t.Errorf("%s is gone though its containers may be there", dir)
				}
			}
			entries := ledgerEntries(t, b.workspaces.Root)
			if len(entries) != len(dirs) {
				t.Errorf("ledger = %+v, want all %d entries", entries, len(dirs))
			}
			for _, entry := range entries {
				if entry.Kind == "chat" && (entry.SessionID != "session-kept" || entry.State != "resumable") {
					t.Errorf("entry = %+v, want it resumable with its session", entry)
				}
			}

			engine.recover()
			clock.add(2 * time.Hour)
			b.wantClear(dirs...)
		})
	}
}

func TestClearingAChatWhileTheEngineIsStuckHoldsUpNoPollOrClaim(t *testing.T) {
	cases := []struct {
		name  string
		leave func(b *containerBench) (chat, dir string)
		after time.Duration
	}{
		{name: "a closed chat", leave: func(b *containerBench) (string, string) {
			return "task-closed", b.leaveChat("task-closed", "claim-closed", time.Hour)
		}},
		{name: "a chat that expires while the daemon runs", after: eightDays, leave: func(b *containerBench) (string, string) {
			b.server.HideOpenChats(true)
			return "task-expiring", b.leaveChat("task-expiring", "claim-expiring", time.Hour)
		}},
		{name: "a chat held under another claim", leave: func(b *containerBench) (string, string) {
			id := b.server.QueueChat("older")
			if _, err := b.link.Link.ClaimTask(b.t.Context(), id); err != nil {
				b.t.Fatal(err)
			}
			return id, b.leaveChat(id, "claim-earlier", time.Hour)
		}},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			b := newContainerBench(t, done)
			engine := newRemovals()
			b.workspaces.Boxes = removingBoxes{Builder: b.builder, removals: engine}
			b.supervisor.Stacks = removingStacks{askedStacks: b.stacks, remove: func(context.Context, string) error { return nil }}
			clock := &movingClock{}
			b.supervisor.Clock = clock.now
			chat, dir := test.leave(b)
			clone := newRepos(t).clone
			ledger := &tasks.Ledger{Path: filepath.Join(b.workspaces.Root, "ledger.json")}
			if _, err := ledger.Change(chat, func(entry *tasks.LedgerEntry) {
				entry.Containers, entry.Clone, entry.Repository = nil, clone, "owner/repo"
			}); err != nil {
				t.Fatal(err)
			}
			b.start()
			t.Cleanup(engine.recover)
			waitFor(t, "the sweep to be over", func() bool { return b.link.fetched() > 2 })
			clock.add(test.after)
			waitFor(t, "the engine to be asked for the chat", func() bool { return engine.count(chat) > 0 })

			fresh := b.server.QueueTask("Asked meanwhile.")

			waitFor(t, "the task asked meanwhile to be done", func() bool {
				return slices.ContainsFunc(b.results(), func(result standards.TaskResultV1) bool {
					return result.Payload.TaskID == fresh && result.Payload.Outcome == standards.TaskResultV1PayloadOutcomeDone
				})
			})
			if gone(dir) || engine.count(chat) != 1 {
				t.Errorf("the folder is gone: %v after asking the engine %d times, want it kept and one try", gone(dir), engine.count(chat))
			}
			engine.recover()
			waitFor(t, "the folder removed", func() bool { return gone(dir) })
		})
	}
}

func TestARetriedSweepLeavesAChatThatIsBeingCleared(t *testing.T) {
	b := newContainerBench(t, done)
	engine := newRemovals()
	b.workspaces.Boxes = removingBoxes{Builder: b.builder, removals: engine}
	swept := newRemovals()
	swept.away = true
	b.supervisor.Stacks = removingStacks{askedStacks: b.stacks, remove: swept.pass}
	sweeps := &cleaner{}
	b.supervisor.Boxing.Cleaner = sweeps
	b.supervisor.Boxing.SweepLimit = 20 * time.Millisecond
	b.supervisor.SweepRetry = time.Millisecond
	dir := b.leaveChat("task-chat", "claim-1", eightDays)
	b.start()
	t.Cleanup(engine.recover)
	waitFor(t, "the chat to be cleared", func() bool { return engine.count("task-chat") > 0 })

	before := sweeps.swept()
	waitFor(t, "more sweeps", func() bool { return sweeps.swept() > before+4 })

	if got := swept.count("task-chat"); got != 1 {
		t.Errorf("the sweeps removed the containers of the chat %d times, want only the one before it was cleared", got)
	}
	engine.recover()
	b.wantClear(dir)
}

func TestAChatThatIsBusyWhenItExpiresIsClearedOnceItIsNot(t *testing.T) {
	b := newContainerBench(t, done)
	b.server.HideOpenChats(true)
	engine := newRemovals()
	var sweeps atomic.Int32
	b.supervisor.Stacks = removingStacks{askedStacks: b.stacks, remove: func(ctx context.Context, taskID string) error {
		if sweeps.Add(1) == 1 {
			return errors.New("the engine is away")
		}
		return errors.Join(engine.pass(ctx, taskID), errors.New("the engine is still away"))
	}}
	b.supervisor.Boxing.Cleaner = &cleaner{}
	clock := &movingClock{}
	b.supervisor.Clock = clock.now
	dir := b.leaveChat("task-chat", "claim-1", time.Hour)
	b.start()
	t.Cleanup(engine.recover)
	waitFor(t, "the first hour to have started", func() bool { return b.link.fetched() > 2 })
	clock.add(time.Minute)
	waitFor(t, "a retried sweep to hold the chat", func() bool { return engine.count("task-chat") == 1 })

	clock.add(eightDays)
	polls := b.link.fetched()
	waitFor(t, "polls after the chat expired", func() bool { return b.link.fetched() > polls+3 })
	engine.recover()

	b.wantClear(dir)
}

// claims asks claiming before each claim, and refuses it.
type claims struct {
	tasks.Link
	claiming func(ctx context.Context)
}

func (l claims) ClaimTask(ctx context.Context, _ string) (standards.TaskAssignedV1, error) {
	l.claiming(ctx)
	return standards.TaskAssignedV1{}, dash.ErrTaskNotClaimable
}

// listedStacks calls listing before it answers which tasks may have containers.
type listedStacks struct {
	*tasks.GitWorkspaces
	listing func()
}

func (w listedStacks) Stacked() ([]string, error) {
	w.listing()
	return w.GitWorkspaces.Stacked()
}

func TestARetriedSweepLeavesATaskThatIsBeingClaimed(t *testing.T) {
	b := newContainerBench(t, done)
	engine := newRemovals()
	engine.away = true
	b.supervisor.Stacks = removingStacks{askedStacks: b.stacks, remove: engine.pass}
	b.supervisor.Boxing.Cleaner = &cleaner{}
	clock := &movingClock{}
	b.supervisor.Clock = clock.now
	claimed := b.server.QueueChat("resumed")
	b.leaveChat(claimed, "claim-1", time.Hour)
	b.leaveFolder(tasks.LedgerEntry{TaskID: "task-other"})

	retried, claiming := make(chan struct{}), make(chan struct{})
	letClaim := sync.OnceFunc(func() { close(claiming) })
	var sweeps atomic.Int32
	b.supervisor.Boxing.Workspaces = listedStacks{GitWorkspaces: b.workspaces, listing: func() {
		if sweeps.Add(1) == 2 {
			close(retried)
			<-claiming
		}
	}}
	b.supervisor.Link = claims{Link: b.link, claiming: func(ctx context.Context) {
		select {
		case <-retried:
		default:
			return
		}
		letClaim()
		for engine.count("task-other") < 2 && ctx.Err() == nil {
			time.Sleep(time.Millisecond)
		}
	}}
	stop := b.start()
	t.Cleanup(letClaim)
	waitFor(t, "the first sweep to be over", func() bool { return b.link.fetched() > 0 })

	clock.add(time.Minute)

	waitFor(t, "the retried sweep to pass the claim", func() bool { return engine.count("task-other") == 2 })
	stop()
	if got := engine.count(claimed); got != 1 {
		t.Errorf("the containers of the task being claimed were removed %d times, want only before it was offered", got)
	}
}

func TestAFolderIsRemovedOnceItsContainersAreGoneWhateverRemovedThem(t *testing.T) {
	b := newContainerBench(t, done)
	dir := b.leave("task-research", "research")
	var tries atomic.Int32
	b.supervisor.Stacks = removingStacks{askedStacks: b.stacks, remove: func(ctx context.Context, taskID string) error {
		if tries.Add(1) == 1 {
			return errors.New("the engine is away")
		}
		return b.builder.Remove(ctx, taskID)
	}}

	b.start()

	b.wantClear(dir)
	b.wantStateEnded("task-research")
}

func TestWhatAnEarlierRunLeftIsSweptOnceTheBenchValueCanBeRead(t *testing.T) {
	b := newContainerBench(t, done)
	b.marking()
	var readable atomic.Bool
	b.builder.Bench = func() string {
		if readable.Load() {
			return benchMark
		}
		return ""
	}
	b.supervisor.SweepRetry = time.Millisecond
	if _, err := b.engine.CreateContainer(t.Context(), docker.ContainerSpec{Name: "dash-task-lost.db", Labels: map[string]string{
		sandbox.LabelBench: benchMark, sandbox.LabelContainer: "dash-task-lost.db", sandbox.LabelLife: "earlier",
	}}); err != nil {
		t.Fatal(err)
	}
	b.start()
	waitFor(t, "several polls", func() bool { return b.link.fetched() > 3 })
	if left := b.engine.left(); len(left) != 1 {
		t.Fatalf("left %v while the value could not be read, want the container", left)
	}

	readable.Store(true)

	b.wantNothingLeft()
}

func TestReleaseAllKeepsAFolderWhoseContainersMayBeThereWithoutAskingTheEngine(t *testing.T) {
	b := newContainerBench(t, done)
	engine := newRemovals()
	b.workspaces.Boxes = removingBoxes{Builder: b.builder, removals: engine}
	dir := b.leaveFolder(tasks.LedgerEntry{TaskID: "task-1"})
	limited, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()

	err := b.workspaces.ReleaseAll(limited, time.Now())

	if _, statErr := os.Stat(dir); err == nil || engine.count("task-1") != 0 || statErr != nil {
		t.Errorf("ReleaseAll() = %v after %d calls with the folder %v, want an error, no call and the folder kept", err, engine.count("task-1"), statErr)
	}
}

// firstAsked is a Dash that runs look as it is first asked for tasks.
type firstAsked struct {
	tasks.Link

	once sync.Once
	look func()
}

func (f *firstAsked) FetchTasks(ctx context.Context) (dash.TaskOffers, error) {
	f.once.Do(f.look)
	return f.Link.FetchTasks(ctx)
}

func TestOneRemovalThatFailsStillHasTheStartWaitForTheOtherRunStates(t *testing.T) {
	b := newContainerBench(t, done)
	var asked atomic.Int32
	b.supervisor.Stacks = removingStacks{askedStacks: b.stacks, remove: func(_ context.Context, taskID string) error {
		if taskID == "task-stuck" {
			return errors.New("the container is held")
		}
		if asked.Add(1) > 1 {
			time.Sleep(200 * time.Millisecond)
		}
		return nil
	}}
	b.leaveFolder(tasks.LedgerEntry{TaskID: "task-stuck"})
	b.leaveFolder(tasks.LedgerEntry{TaskID: "task-other"})
	if _, err := b.supervisor.States.OpenBoxed("task-other"); err != nil {
		t.Fatal(err)
	}
	ended := make(chan bool, 1)
	b.supervisor.Link = &firstAsked{Link: b.link, look: func() {
		state, held, err := b.supervisor.States.State("task-other")
		ended <- err == nil && (!held || state.Ended())
	}}

	b.start()

	select {
	case got := <-ended:
		if !got {
			t.Error("the other task's run state had not ended when Dash was first asked for tasks")
		}
	case <-time.After(30 * time.Second):
		t.Fatal("Dash was never asked for tasks")
	}
}

// heldEngine is the bench's engine with a container it will not remove and one
// it never answers about. Like the real client, it fails a call whose context
// has ended.
type heldEngine struct {
	*boxEngine

	refused, unanswered string
	// slowFrom is the task whose containers, listed again, take a while.
	slowFrom string
	listings atomic.Int32
}

func (e *heldEngine) RemoveContainer(ctx context.Context, id string) error {
	held := e.held(id)
	switch {
	case ctx.Err() != nil:
		return ctx.Err()
	case held != nil && held.spec.Name == e.refused:
		return docker.ErrConflict
	case held != nil && held.spec.Name == e.unanswered:
		<-ctx.Done()
		return ctx.Err()
	}
	return e.boxEngine.RemoveContainer(ctx, id)
}

func (e *heldEngine) ListContainers(ctx context.Context, labels map[string]string) ([]docker.ContainerSummary, error) {
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if labels[sandbox.LabelTaskID] == e.slowFrom && e.listings.Add(1) > 1 {
		time.Sleep(200 * time.Millisecond)
	}
	return e.boxEngine.ListContainers(ctx, labels)
}

func (e *heldEngine) ListNetworks(ctx context.Context, labels map[string]string) ([]docker.Network, error) {
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	return e.boxEngine.ListNetworks(ctx, labels)
}

func TestAStartWaitsForRunStatesOnlyWhenTheEngineAnsweredEveryCall(t *testing.T) {
	const limit = 2 * time.Second
	const stuck = "dash-task-task-stuck.task.runner"
	cases := []struct {
		name       string
		unanswered string
	}{
		{name: "one container is refused until the limit"},
		{name: "another is never answered about", unanswered: "dash-task-task-hung.task.runner"},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			b := newContainerBench(t, done)
			b.marking()
			b.leave("task-stuck", "research")
			b.leave("task-other", "research")
			if test.unanswered != "" {
				b.leave("task-hung", "research")
			}
			b.builder.Engine = &heldEngine{boxEngine: b.engine, refused: stuck, unanswered: test.unanswered, slowFrom: "task-other"}
			b.builder.CleanupLimit = 2 * limit
			b.supervisor.Boxing.SweepLimit = limit
			var started time.Time
			type poll struct {
				after time.Duration
				ended bool
			}
			polled := make(chan poll, 1)
			b.supervisor.Link = &firstAsked{Link: b.link, look: func() {
				state, held, err := b.supervisor.States.State("task-other")
				polled <- poll{after: time.Since(started), ended: err == nil && (!held || state.Ended())}
			}}

			started = time.Now()
			b.start()

			select {
			case got := <-polled:
				if test.unanswered == "" && !got.ended {
					t.Error("the other task's run state had not ended when Dash was first asked for tasks")
				}
				if test.unanswered != "" && got.after > limit*7/4 {
					t.Errorf("Dash was first asked after %s, want about %s, as the engine did not answer", got.after, limit)
				}
				if got.after > 2*limit+time.Second {
					t.Errorf("Dash was first asked after %s, want %s at most", got.after, 2*limit)
				}
			case <-time.After(30 * time.Second):
				t.Fatal("Dash was never asked for tasks")
			}
			if said := b.output.String(); !strings.Contains(said, stuck+" was left") {
				t.Errorf("the owner was told %q, want %s named", said, stuck)
			}
		})
	}
}
