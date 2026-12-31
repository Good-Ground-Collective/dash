package tasks_test

import (
	"bufio"
	"context"
	"errors"
	"io"
	"net/netip"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const benchMark = "AAAAAAAAAAAAAAAAAAAAAAAAAA"

// dashDown is a Dash that answers no request for tasks.
type dashDown struct {
	tasks.Link

	asked atomic.Int32
}

func (u *dashDown) FetchTasks(context.Context) (dash.TaskOffers, error) {
	u.asked.Add(1)
	return dash.TaskOffers{}, errors.New("no route to Dash")
}

// unlisted is a Dash that does not say which chats are open.
type unlisted struct{ tasks.Link }

func (u unlisted) FetchTasks(ctx context.Context) (dash.TaskOffers, error) {
	offers, err := u.Link.FetchTasks(ctx)
	offers.Chats = nil
	return offers, err
}

// cleaner sweeps with sweep, and notes each sweep and prune.
type cleaner struct {
	sweep func(ctx context.Context, call int) error
	prune func(ctx context.Context)

	mu      sync.Mutex
	sweeps  int
	started int
	pruned  [][]string
}

func (c *cleaner) Sweep(ctx context.Context) error {
	c.mu.Lock()
	c.sweeps++
	call := c.sweeps
	c.mu.Unlock()
	if c.sweep == nil {
		return nil
	}
	return c.sweep(ctx, call)
}

// Prune notes the images to keep as they are once the pruning is let go on.
func (c *cleaner) Prune(ctx context.Context, keep sandbox.Kept) error {
	c.mu.Lock()
	c.started++
	c.mu.Unlock()
	if c.prune != nil {
		c.prune(ctx)
	}
	kept, err := keep(ctx)
	c.mu.Lock()
	c.pruned = append(c.pruned, kept)
	c.mu.Unlock()
	return err
}

func (c *cleaner) pruning() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.started
}

func (c *cleaner) swept() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.sweeps
}

func (c *cleaner) prunes() [][]string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return slices.Clone(c.pruned)
}

// marking has the bench's builder mark what it makes as the bench's and sweep
// for it.
func (b *containerBench) marking() {
	b.builder.Bench = func() string { return benchMark }
	b.supervisor.Boxing.Cleaner = b.builder
}

// earlierBuilder is the builder of a daemon that ran before this one.
func (b *containerBench) earlierBuilder() *sandbox.Builder {
	return &sandbox.Builder{
		Engine: b.engine, Records: b.workspaces, Caps: b.builder.Caps, Version: b.builder.Version,
		Bench: b.builder.Bench, HealthPoll: time.Millisecond,
		HostAddresses: func() ([]netip.Addr, error) { return []netip.Addr{netip.MustParseAddr("203.0.113.9")}, nil },
	}
}

// leave is a boxed task an earlier daemon died running: its folder, its
// containers and network and its state.
func (b *containerBench) leave(taskID, kind string) (dir string) {
	b.t.Helper()

	task := standards.TaskAssignedV1{Payload: standards.TaskAssignedV1Payload{TaskID: taskID, ClaimID: "claim-" + taskID, Kind: kind}}
	dir, err := b.workspaces.PrepareBoxed(b.t.Context(), task)
	if err != nil {
		b.t.Fatal(err)
	}
	stack, err := b.earlierBuilder().Build(b.t.Context(), sandbox.Request{TaskID: taskID, ClaimID: "claim-" + taskID, Dir: dir, Boxed: true})
	if err != nil {
		b.t.Fatal(err)
	}
	if _, err := stack.CreateRunner(b.t.Context(), sandbox.RunnerSpec{Script: b.script, Task: dir}); err != nil {
		b.t.Fatal(err)
	}
	if kind == "chat" {
		if err := b.workspaces.Remember(b.t.Context(), taskID, tasks.Session{ClaimID: "claim-" + taskID, SessionID: "session-kept", State: "running", At: time.Now()}); err != nil {
			b.t.Fatal(err)
		}
	}
	if _, err := b.supervisor.States.OpenBoxed(taskID); err != nil {
		b.t.Fatal(err)
	}
	return dir
}

func gone(path string) bool {
	_, err := os.Lstat(path)
	return errors.Is(err, os.ErrNotExist)
}

// wantNoRunFolders waits until the folder of the runs' own folders holds none.
func (b *bench) wantNoRunFolders() {
	b.t.Helper()

	folder := filepath.Join(b.agentic, ".tasks")
	waitFor(b.t, "no run folder left", func() bool {
		if err := os.Chmod(folder, 0o700); errors.Is(err, os.ErrNotExist) {
			return true
		}
		entries, err := os.ReadDir(folder)
		return err == nil && len(entries) == 0
	})
}

func (b *bench) wantStateEnded(taskID string) {
	b.t.Helper()

	waitFor(b.t, "the run's state ended", func() bool {
		state, held, err := b.supervisor.States.State(taskID)
		return err == nil && (!held || state.Ended())
	})
}

func TestAStartRemovesWhatACrashLeftWhenDashCannotBeReached(t *testing.T) {
	b := newContainerBench(t, done)
	b.marking()
	research := b.leave("task-research", "research")
	chat := b.leave("task-chat", "chat")
	if _, err := b.engine.CreateContainer(t.Context(), docker.ContainerSpec{Name: "dash-task-lost.db", Labels: map[string]string{
		sandbox.LabelBench: benchMark, sandbox.LabelContainer: "dash-task-lost.db", sandbox.LabelLife: "earlier",
	}}); err != nil {
		t.Fatal(err)
	}
	dashState := t.TempDir()
	configs := filepath.Join(dashState, "mission-config", "task-old")
	runFolder := filepath.Join(b.agentic, ".tasks", "task-research-old")
	boxedRunFolder := filepath.Join(tasks.BoxedTokenFolders(b.supervisor.Boxing.StateDir), "task-research-old")
	for _, dir := range []string{configs, runFolder, boxedRunFolder} {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	b.supervisor.Env = staticEnv{tasks.Environment{AgenticStateDir: b.agentic, DashStateDir: dashState}}
	link := &dashDown{Link: b.link}
	b.supervisor.Link = link

	b.start()

	waitFor(t, "Dash to be asked", func() bool { return link.asked.Load() > 0 })
	if left := b.engine.left(); len(left) != 0 {
		t.Errorf("left %v at the first poll, want nothing", left)
	}
	for _, path := range []string{research, configs, runFolder, boxedRunFolder} {
		if !gone(path) {
			t.Errorf("%s was still there at the first poll", path)
		}
	}
	if state, held, err := b.supervisor.States.State("task-research"); err != nil || held && !state.Ended() {
		t.Errorf("state of the research task = %+v, %v, want it ended at the first poll", state, err)
	}
	if state, held, err := b.supervisor.States.State("task-chat"); err != nil || !held || state.Ended() {
		t.Errorf("state of the chat = %+v, %v, %v, want it kept", state, held, err)
	}
	entries := ledgerEntries(t, b.workspaces.Root)
	if len(entries) != 1 || entries[0].TaskID != "task-chat" || entries[0].SessionID != "session-kept" || entries[0].State != "resumable" || len(entries[0].Containers) != 0 || entries[0].Network != "" {
		t.Errorf("ledger = %+v, want the chat alone, resumable with its session and no stack", entries)
	}
	if gone(chat) {
		t.Errorf("the chat's folder %s is gone", chat)
	}
}

// silentAfterSeconds gives the bench's chats a silence limit of real seconds. A
// held limit fired by hand can be restarted by the daemon noting the runner's
// start or output afterwards. The limit counts preparation too, so it leaves
// that room.
func silentAfterSeconds(b *bench) {
	b.link.limits = &standards.TaskAssignedV1PayloadLimits{MaxRunSeconds: 1800, PermissionWaitSeconds: 900, SilenceLimitSeconds: new(5)}
}

func TestEveryEndingOfABoxedTaskLeavesNothing(t *testing.T) {
	var limits <-chan *time.Timer
	running := func(b *containerBench) {
		waitFor(b.t, "the runner to start", func() bool { return b.startLine() != nil })
	}
	expire := func(b *containerBench, _ string, _ func()) {
		running(b)
		(<-limits).Reset(0)
	}
	holdLimit := func(b *containerBench) { limits = holdTheLimit(b.bench) }
	cases := []struct {
		name   string
		runner func(*bufio.Scanner, io.Writer) int
		chat   bool
		setup  func(b *containerBench)
		end    func(b *containerBench, taskID string, stop func())
	}{
		{name: "done", runner: done},
		{name: "failed", runner: func(*bufio.Scanner, io.Writer) int { return 1 }},
		{name: "cancelled", runner: untilCancelled, end: func(b *containerBench, id string, _ func()) {
			running(b)
			b.server.RequestTaskCancel(id)
		}},
		{name: "time limit", runner: untilCancelled, setup: holdLimit, end: expire},
		{name: "silence limit", runner: deaf, chat: true, setup: func(b *containerBench) { silentAfterSeconds(b.bench) }},
		{name: "lease lost", runner: untilCancelled, end: func(b *containerBench, id string, _ func()) {
			running(b)
			b.server.ExpireTaskLease(id)
		}},
		{name: "shutdown", runner: untilCancelled, end: func(b *containerBench, _ string, stop func()) {
			running(b)
			stop()
		}},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			b := newContainerBench(t, test.runner)
			repos := b.withRepository()
			b.marking()
			if test.setup != nil {
				test.setup(b)
			}
			var id string
			if test.chat {
				id = b.server.QueueChat("talk")
			} else {
				id = b.server.QueueTask("work")
			}
			stop := b.start()
			if test.end != nil {
				test.end(b, id, stop)
			}

			waitFor(t, "the folder removed", func() bool {
				folders, err := filepath.Glob(filepath.Join(b.workspaces.Root, id+"*"))
				return err == nil && len(folders) == 0 && b.startLine() != nil && len(ledgerEntries(t, b.workspaces.Root)) == 0
			})
			b.wantNothingLeft()
			b.wantNoRunFolders()
			b.wantStateEnded(id)
			if listed := git(t, repos.clone, "worktree", "list", "--porcelain"); strings.Count(listed, "worktree ") != 1 {
				t.Errorf("worktrees of the clone = %q, want the clone alone", listed)
			}
			if asked := b.stacks.asked(); len(asked) == 0 || asked[0].Repository != "owner/repo" || !slices.Contains(b.boxes.ran, "make") {
				t.Errorf("stacks asked = %+v after the runs %v, want a clone of owner/repo", asked, b.boxes.ran)
			}
		})
	}
}

// boxesOnThisMachine runs the git of a boxed folder with the node of this
// machine, and leaves the containers to the builder.
type boxesOnThisMachine struct {
	*localContainers
	builder *sandbox.Builder
}

func (b boxesOnThisMachine) Remove(ctx context.Context, taskID string) error {
	return b.builder.Remove(ctx, taskID)
}

// withRepository has every task of the bench name a repository the bench has a
// clone of.
func (b *containerBench) withRepository() *repos {
	b.t.Helper()

	repos := newRepos(b.t)
	repos.record("session-0", "owner/repo", repos.clone)
	b.link.repository = new("owner/repo")
	b.workspaces = repos.workspaces(gitHubURL)
	b.boxes = &localContainers{}
	b.workspaces.Boxes = boxesOnThisMachine{localContainers: b.boxes, builder: b.builder}
	b.builder.Records = b.workspaces
	b.supervisor.Workspaces, b.supervisor.Boxing.Workspaces = b.workspaces, b.workspaces
	return repos
}

func TestAStartThatCannotTellItsOwnContainersKeepsThemAndSaysHowToRemoveThem(t *testing.T) {
	for name, value := range map[string]string{"the value cannot be read": "", "the value was made again": "BBBBBBBBBBBBBBBBBBBBBBBBBB"} {
		t.Run(name, func(t *testing.T) {
			b := newContainerBench(t, done)
			b.marking()
			dir := b.leave("task-research", "research")
			left := b.engine.left()
			b.builder.Bench = func() string { return value }
			b.supervisor.SweepRetry = time.Millisecond
			link := &dashDown{Link: b.link}
			b.supervisor.Link = link

			b.start()
			waitFor(t, "Dash to be asked", func() bool { return link.asked.Load() > 2 })

			if diff := cmp.Diff(left, b.engine.left()); diff != "" {
				t.Errorf("the engine holds (-want +got):\n%s", diff)
			}
			if gone(dir) || len(ledgerEntries(t, b.workspaces.Root)) != 1 {
				t.Errorf("the folder is gone: %v, ledger = %+v, want both kept", gone(dir), ledgerEntries(t, b.workspaces.Root))
			}
			if state, held, err := b.supervisor.States.State("task-research"); err != nil || !held || state.Ended() {
				t.Errorf("state = %+v, %v, %v, want it kept", state, held, err)
			}
			if said := b.output.String(); !strings.Contains(said, "docker rm -f -v dash-task-task-research.task.holder dash-task-task-research.task.runner`") {
				t.Errorf("the owner was told %q, want how to remove the containers", said)
			}

			removeByHand(t, b.engine)
			waitFor(t, "the folder removed", func() bool {
				return gone(dir) && len(ledgerEntries(t, b.workspaces.Root)) == 0
			})
		})
	}
}

// removeByHand removes every container and then every network, as the owner
// would.
func removeByHand(t *testing.T, engine *boxEngine) {
	t.Helper()

	containers, err := engine.ListContainers(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, container := range containers {
		if err := engine.RemoveContainer(t.Context(), container.ID); err != nil {
			t.Fatal(err)
		}
	}
	networks, err := engine.ListNetworks(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, network := range networks {
		if err := engine.RemoveNetwork(t.Context(), network.ID); err != nil {
			t.Fatal(err)
		}
	}
}

func TestTheOwnerIsToldWhenWhatStopsTheSweepChanges(t *testing.T) {
	b := newContainerBench(t, done)
	sweeps := &cleaner{sweep: func(_ context.Context, call int) error {
		if call == 1 {
			return errors.New("the engine is away")
		}
		return errors.New("a container is held")
	}}
	b.supervisor.Boxing.Cleaner = sweeps
	b.supervisor.SweepRetry = time.Millisecond
	b.start()

	waitFor(t, "several sweeps", func() bool { return sweeps.swept() > 5 })

	said := b.output.String()
	if strings.Count(said, "the engine is away") != 1 || strings.Count(said, "a container is held") != 1 {
		t.Errorf("the owner was told %q, want each problem once", said)
	}
}

func TestARetriedSweepLeavesTheTasksThisDaemonStartedAndHoldsUpNoPoll(t *testing.T) {
	b := newContainerBench(t, untilCancelled)
	b.marking()
	release := make(chan struct{})
	retries := &cleaner{}
	retries.sweep = func(ctx context.Context, call int) error {
		if call == 3 {
			select {
			case <-release:
			case <-ctx.Done():
			}
		}
		return errors.Join(b.builder.Sweep(ctx), errors.New("the engine is busy"))
	}
	b.supervisor.Boxing.Cleaner = retries
	b.supervisor.SweepRetry = time.Millisecond
	id := b.server.QueueTask("work")
	b.start()
	waitFor(t, "the runner to start", func() bool { return b.startLine() != nil })

	waitFor(t, "a retry held up", func() bool { return retries.swept() >= 3 })
	polls := b.link.fetched()
	waitFor(t, "polls while a retry is held", func() bool { return b.link.fetched() > polls+3 })
	close(release)
	before := retries.swept()
	waitFor(t, "more retries", func() bool { return retries.swept() > before+3 })

	if removed := slices.ContainsFunc(b.engine.happened(), func(event string) bool {
		return strings.HasPrefix(event, "remove ") && strings.HasSuffix(event, ".task.runner")
	}); removed {
		t.Errorf("a retry removed the running task's runner: %v", b.engine.happened())
	}
	b.server.RequestTaskCancel(id)
	b.waitForResult()
}

func TestOnceAnHourTheDiskIsPrunedKeepingWhatChatsLastRanInWithoutHoldingUpPolls(t *testing.T) {
	b := newContainerBench(t, done)
	release := make(chan struct{})
	prunes := &cleaner{prune: func(ctx context.Context) {
		select {
		case <-release:
		case <-ctx.Done():
		}
	}}
	b.supervisor.Boxing.Cleaner = prunes
	var ahead atomic.Int64
	b.supervisor.Clock = func() time.Time { return time.Now().Add(time.Duration(ahead.Load())) }
	b.supervisor.Link = unlisted{Link: b.link}
	ledger := &tasks.Ledger{Path: filepath.Join(b.workspaces.Root, "ledger.json")}
	if err := os.MkdirAll(b.workspaces.Root, 0o700); err != nil {
		t.Fatal(err)
	}
	chat := tasks.LedgerEntry{
		TaskID: "task-chat", Kind: "chat", Boxed: true, State: "resumable", RanImage: "sha256:ran", UpdatedAt: time.Now(),
		Dir: filepath.Join(b.workspaces.Root, "task-chat.boxed-x"),
	}
	if err := ledger.Add(chat); err != nil {
		t.Fatal(err)
	}
	b.start()
	waitFor(t, "several polls", func() bool { return b.link.fetched() > 3 })
	if got := prunes.prunes(); len(got) != 0 {
		t.Fatalf("pruned %v within the first hour", got)
	}

	ahead.Store(int64(2 * time.Hour))
	waitFor(t, "a prune", func() bool { return prunes.pruning() == 1 })
	polls := b.link.fetched()
	waitFor(t, "polls while the prune is held", func() bool { return b.link.fetched() > polls+3 })
	suspended := chat
	suspended.TaskID, suspended.RanImage = "task-later", "sha256:later"
	suspended.Dir = filepath.Join(b.workspaces.Root, "task-later.boxed-x")
	if err := ledger.Add(suspended); err != nil {
		t.Fatal(err)
	}
	close(release)
	waitFor(t, "the prune done", func() bool { return len(prunes.prunes()) == 1 })

	if diff := cmp.Diff([][]string{{"sha256:ran", "sha256:later"}}, prunes.prunes()); diff != "" {
		t.Errorf("prunes kept (-want +got):\n%s", diff)
	}
}

func TestClosingOrShelvingAChatRemovesTheStackItStillHas(t *testing.T) {
	for name, end := range map[string]func(*tasks.GitWorkspaces, context.Context, string) error{
		"closed":  (*tasks.GitWorkspaces).Release,
		"expired": (*tasks.GitWorkspaces).Shelve,
	} {
		t.Run(name, func(t *testing.T) {
			b := newContainerBench(t, done)
			dir := b.leave("task-chat", "chat")

			if err := end(b.workspaces, t.Context(), "task-chat"); err != nil {
				t.Fatalf("ending the chat failed: %v", err)
			}

			if left := b.engine.left(); len(left) != 0 || !gone(dir) {
				t.Errorf("left %v and the folder %v, want neither", left, !gone(dir))
			}
		})
	}
}
