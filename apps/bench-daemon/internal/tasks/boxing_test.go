package tasks_test

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net/netip"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// containerBench is a bench that runs its tasks in containers of a fake engine.
type containerBench struct {
	*bench

	engine     *boxEngine
	workspaces *tasks.GitWorkspaces
	builder    *sandbox.Builder
	script     string
	stacks     *askedStacks

	mu   sync.Mutex
	line map[string]any
}

// askedStacks is the real builder, noting what it is asked to build.
type askedStacks struct {
	*sandbox.Builder

	mu       sync.Mutex
	requests []sandbox.Request
}

func (s *askedStacks) Build(ctx context.Context, request sandbox.Request) (*sandbox.Stack, error) {
	s.mu.Lock()
	s.requests = append(s.requests, request)
	s.mu.Unlock()
	return s.Builder.Build(ctx, request)
}

func (s *askedStacks) asked() []sandbox.Request {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.requests)
}

type fixedScript string

func (s fixedScript) Script(context.Context) (string, error) { return string(s), nil }

// newContainerBench is a bench whose runner reads the start line and then does as
// behave says.
func newContainerBench(t *testing.T, behave func(in *bufio.Scanner, out io.Writer) int) *containerBench {
	t.Helper()

	b := &containerBench{bench: newBench(t, "done"), script: filepath.Join(t.TempDir(), "runner.mjs")}
	b.engine = newBoxEngine(t, func(in *bufio.Scanner, out io.Writer) int {
		if !in.Scan() {
			return 1
		}
		var start map[string]any
		if err := json.Unmarshal(in.Bytes(), &start); err != nil {
			return 1
		}
		b.mu.Lock()
		b.line = start
		b.mu.Unlock()
		return behave(in, out)
	})
	b.workspaces = tasks.NewGitWorkspaces(t.TempDir(), t.TempDir(), harness.ExecRunner{Path: os.Getenv("PATH")})
	b.builder = &sandbox.Builder{
		Engine:  b.engine,
		Records: b.workspaces,
		Caps:    func() (sandbox.Caps, error) { return sandbox.Caps{CPUs: 1024, MemoryBytes: 1 << 30, PIDs: 100}, nil },
		Version: "1.2.3",
		HostAddresses: func() ([]netip.Addr, error) {
			return []netip.Addr{netip.MustParseAddr("203.0.113.9")}, nil
		},
		HealthPoll: time.Millisecond,
	}
	b.workspaces.Boxes = b.builder
	b.supervisor.Workspaces = b.workspaces
	b.stacks = &askedStacks{Builder: b.builder}
	b.supervisor.Stacks = b.stacks
	b.supervisor.Boxing = &tasks.Boxing{
		OS:         "linux",
		Workspaces: b.workspaces,
		Runner:     fixedScript(b.script),
		Images:     b.builder,
		BaseRetry:  5 * time.Millisecond,
	}
	return b
}

func (b *containerBench) startLine() map[string]any {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.line
}

// done is a runner that reports its task done at once.
func done(_ *bufio.Scanner, out io.Writer) int {
	boxSay(out, map[string]any{"type": "ready", "protocol": 1})
	boxSay(out, map[string]any{"type": "result", "outcome": "done", "answer": "forty-two"})
	return 0
}

// untilCancelled is a runner that works until it is told to stop.
func untilCancelled(in *bufio.Scanner, out io.Writer) int {
	boxSay(out, map[string]any{"type": "ready", "protocol": 1})
	for in.Scan() {
		if strings.Contains(in.Text(), `"type":"cancel"`) {
			boxSay(out, map[string]any{"type": "result", "outcome": "cancelled"})
			return 0
		}
	}
	return 1
}

// deaf is a runner that ignores everything until it is killed.
func deaf(in *bufio.Scanner, _ io.Writer) int {
	for in.Scan() {
	}
	return 0
}

func (b *containerBench) wantNothingLeft() {
	b.t.Helper()

	waitFor(b.t, "every container and network removed", func() bool { return len(b.engine.left()) == 0 })
}

func (b *containerBench) wantNoHostRunner() {
	b.t.Helper()

	if started := b.runner.started(); started != 0 {
		b.t.Errorf("%d runners started on this machine, want none", started)
	}
}

func TestSupervisorRunsABoxedTaskInAContainer(t *testing.T) {
	b := newContainerBench(t, done)
	id := b.server.QueueTask("what is it")

	b.start()
	got := b.waitForResult().Payload

	if got.Outcome != standards.TaskResultV1PayloadOutcomeDone || got.Answer == nil || *got.Answer != "forty-two" {
		t.Fatalf("result = %+v (failure %+v), want done", got, got.Failure)
	}
	b.wantNothingLeft()
	b.wantNoHostRunner()

	runner := b.engine.runner(t)
	targets := map[string]string{}
	for _, mount := range runner.Mounts {
		targets[mount.Target] = mount.Source
	}
	state, _, err := b.supervisor.States.State(id)
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]string{
		"/run/dash/agentic":    state.MailboxRoot(),
		"/run/dash/state":      state.HooksRoot(),
		"/opt/dash/runner":     filepath.Dir(b.script),
		"/opt/dash/pnpm-store": "dash-pnpm-store",
	}
	for target, source := range want {
		if targets[target] != source {
			t.Errorf("mount at %s = %q, want %q", target, targets[target], source)
		}
	}
	if !strings.HasPrefix(targets["/workspace"], b.workspaces.Root+string(filepath.Separator)+id+".boxed-") {
		t.Errorf("mount at /workspace = %q, want the task's boxed folder", targets["/workspace"])
	}
	if !strings.HasPrefix(targets["/run/dash/token"], filepath.Join(b.agentic, ".tasks", id+"-")) {
		t.Errorf("mount at /run/dash/token = %q, want the run's own folder", targets["/run/dash/token"])
	}
	if len(runner.Mounts) != 6 {
		t.Errorf("mounts = %+v, want six", runner.Mounts)
	}

	wantStart := []any{"/workspace", "/usr/local/bin/claude", map[string]any{"pluginPaths": []any{
		"/opt/dash/plugins/dash-heartbeats", "/opt/dash/plugins/flight-rules",
	}}}
	line := b.startLine()
	if diff := cmp.Diff(wantStart, []any{line["cwd"], line["claudePath"], line["boxed"]}); diff != "" {
		t.Errorf("start line (-want +got):\n%s", diff)
	}
}

func TestBoxedRunnerHasOnlyItsFixedEnvironment(t *testing.T) {
	b := newContainerBench(t, done)
	id := b.server.QueueTask("environment")

	b.start()
	b.waitForResult()

	runner := b.engine.runner(t)
	var names []string
	values := map[string]string{}
	for _, entry := range runner.Env {
		name, value, _ := strings.Cut(entry, "=")
		names = append(names, name)
		values[name] = value
	}
	want := []string{
		"AGENTIC_STATE_DIR", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CONFIG_DIR", "DASH_CLAUDE_PATH", "DASH_STATE_DIR",
		"DASH_TASK_ID", "GH_CONFIG_DIR", "GH_TOKEN", "GIT_ASKPASS", "GIT_CONFIG_COUNT", "GIT_CONFIG_KEY_0",
		"GIT_CONFIG_VALUE_0", "HOME", "OTEL_RESOURCE_ATTRIBUTES", "npm_config_store_dir",
		"pnpm_config_store_dir",
	}
	github := []string{"FLIGHT_RULES_GITHUB_APP_SLUG", "FLIGHT_RULES_GITHUB_APP_TOKEN_FILE", "GIT_CONFIG_KEY_1", "GIT_CONFIG_VALUE_1"}
	slices.Sort(names)
	got := slices.DeleteFunc(slices.Clone(names), func(name string) bool { return slices.Contains(github, name) })
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("variables (-want +got):\n%s", diff)
	}
	if values["DASH_TASK_ID"] != id || values["CLAUDE_CONFIG_DIR"] != "/run/dash/state/claude" {
		t.Errorf("environment = %v", runner.Env)
	}
	for name, value := range values {
		if strings.HasPrefix(value, b.out) || strings.HasPrefix(value, b.agentic) || strings.HasPrefix(value, b.workspaces.Root) {
			t.Errorf("%s names a path of this machine: %s", name, value)
		}
	}

	served := defaultPersonalCredentials()
	for _, spec := range b.engine.created() {
		said := []string{spec.Name, strings.Join(spec.Command, " "), strings.Join(spec.Entrypoint, " ")}
		for name, value := range spec.Labels {
			said = append(said, name+"="+value)
		}
		for _, text := range said {
			if strings.Contains(text, served.Claude.Token) || served.GitHub != nil && strings.Contains(text, served.GitHub.Token) {
				t.Errorf("%s shows a token in its name, command or labels", spec.Name)
			}
		}
		if spec.Name != runner.Name && len(spec.Env) != 0 {
			t.Errorf("%s is given an environment: %v", spec.Name, len(spec.Env))
		}
	}
}

// The runner's state root names no service unit of this machine, so the hooks
// in a box look for none.
func TestBoxedRunnerStateRootNamesAUnitTheContainerHas(t *testing.T) {
	b := newContainerBench(t, done)
	id := b.server.QueueTask("unit")

	b.start()
	b.waitForResult()

	state, _, err := b.supervisor.States.State(id)
	if err != nil {
		t.Fatal(err)
	}
	marker, err := os.ReadFile(filepath.Join(state.HooksRoot(), "bench-daemon.json"))
	if err != nil {
		t.Fatal(err)
	}
	var said struct{ ServiceUnit string }
	if err := json.Unmarshal(marker, &said); err != nil || said.ServiceUnit != "/" || !state.Boxed {
		t.Errorf("marker = %s (%v), boxed %t, want the unit /", marker, err, state.Boxed)
	}
}

func TestBoxedTaskThatCannotStartFailsAndNothingRunsOnThisMachine(t *testing.T) {
	runner, holder := ".task.runner", ".task.holder"
	cases := []struct {
		name, step, suffix, code string
	}{
		{"the network", "create network", "", "runner_error"},
		{"the store", "create volume", "", "runner_error"},
		{"the holder", "create", holder, sandbox.CodeNetworkFailed},
		{"the holder's start", "start", holder, sandbox.CodeNetworkFailed},
		{"a helper", "create", ".nft", sandbox.CodeNetworkFailed},
		{"the rules", "run sh", ".nft", sandbox.CodeNetworkFailed},
		{"the check", "run nft", ".nft", sandbox.CodeNetworkFailed},
		{"the runner's container", "create", runner, "runner_error"},
		{"the attach", "attach", runner, "runner_error"},
		{"the start", "start", runner, "runner_error"},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			b := newContainerBench(t, done)
			b.engine.fails = func(step, name string) bool { return step == test.step && strings.HasSuffix(name, test.suffix) }
			b.server.QueueTask(test.name)

			b.start()
			got := b.waitForResult().Payload

			if got.Outcome != standards.TaskResultV1PayloadOutcomeFailed || got.Failure == nil || got.Failure.Code != test.code {
				t.Errorf("result = %s %+v, want failed with %s", got.Outcome, got.Failure, test.code)
			}
			b.wantNoHostRunner()
			b.wantNothingLeft()
			if b.startLine() != nil {
				t.Error("the runner was started")
			}
		})
	}
}

func TestBoxedTaskEndsWithTheSameCodesAsOnThisMachine(t *testing.T) {
	cases := []struct {
		name    string
		runner  func(*bufio.Scanner, io.Writer) int
		act     func(b *containerBench, id string)
		outcome standards.TaskResultV1PayloadOutcome
		code    string
		killed  bool
	}{
		{
			name: "cancel", runner: untilCancelled, outcome: standards.TaskResultV1PayloadOutcomeCancelled,
			act: func(b *containerBench, id string) { b.server.RequestTaskCancel(id) },
		},
		{
			name: "cancel ignored", runner: deaf, outcome: standards.TaskResultV1PayloadOutcomeCancelled, killed: true,
			act: func(b *containerBench, id string) { b.server.RequestTaskCancel(id) },
		},
		{
			name: "time limit", runner: deaf, outcome: standards.TaskResultV1PayloadOutcomeFailed, code: "time_limit", killed: true,
			act: func(*containerBench, string) {},
		},
		{
			name: "lost lease", runner: deaf, killed: true,
			act: func(b *containerBench, id string) { b.server.ExpireTaskLease(id) },
		},
		{
			name: "exit with no result", code: "runner_error", outcome: standards.TaskResultV1PayloadOutcomeFailed,
			runner: func(*bufio.Scanner, io.Writer) int { return 3 },
			act:    func(*containerBench, string) {},
		},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			b := newContainerBench(t, test.runner)
			if test.name == "time limit" {
				b.supervisor.TimeLimit, b.supervisor.LimitGrace = 300*time.Millisecond, time.Millisecond
			}
			id := b.server.QueueTask(test.name)

			b.start()
			waitFor(t, "the runner", func() bool { return b.startLine() != nil })
			test.act(b, id)

			if test.outcome == "" {
				b.wantNothingLeft()
				if results := b.results(); len(results) != 0 {
					t.Errorf("results = %+v, want none for a lost lease", results)
				}
			} else {
				got := b.waitForResult().Payload
				code := ""
				if got.Failure != nil {
					code = got.Failure.Code
				}
				if got.Outcome != test.outcome || code != test.code {
					t.Errorf("result = %s %q, want %s %q", got.Outcome, code, test.outcome, test.code)
				}
				b.wantNothingLeft()
			}
			killed := slices.ContainsFunc(b.engine.happened(), func(event string) bool { return strings.HasPrefix(event, "kill ") })
			if killed != test.killed {
				t.Errorf("killed = %t, want %t", killed, test.killed)
			}
		})
	}
}

func TestSupervisorStopsAndCarriesOnWithAnEngineThatKillsNothing(t *testing.T) {
	b := newContainerBench(t, deaf)
	b.engine.fails = func(step, name string) bool {
		return strings.HasSuffix(name, ".task.runner") && (step == "kill" || step == "remove")
	}
	id := b.server.QueueTask("stuck")

	b.start()
	waitFor(t, "the runner", func() bool { return b.startLine() != nil })
	b.server.RequestTaskCancel(id)

	got := b.waitForResult().Payload
	if got.Outcome != standards.TaskResultV1PayloadOutcomeCancelled {
		t.Errorf("result = %s %+v, want cancelled", got.Outcome, got.Failure)
	}
	polls := len(b.engine.happened())
	b.server.QueueTask("another")
	waitFor(t, "the next task", func() bool { return len(b.engine.happened()) > polls })
}

func TestSupervisorRunsEachTaskWhereItAsks(t *testing.T) {
	cases := []struct {
		name, os, sandbox, network string
		code                       string
		host, blocked              bool
	}{
		{name: "nothing said", os: "linux", blocked: true},
		{name: "a container", os: "darwin", sandbox: "container", blocked: true},
		{name: "the internet", os: "linux", network: "internet", blocked: true},
		{name: "a network nobody knows", os: "linux", network: "Local", blocked: true},
		{name: "the local network", os: "linux", network: "local"},
		{name: "the host on macOS", os: "darwin", sandbox: "host", host: true},
		{name: "the host on Linux", os: "linux", sandbox: "host", code: "host_not_supported"},
		{name: "somewhere unknown", os: "darwin", sandbox: "vm", code: "unknown_sandbox"},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			b := newContainerBench(t, done)
			b.supervisor.Boxing.OS = test.os
			id := b.server.QueueTask(test.name)
			b.server.PlaceTask(id, test.sandbox, test.network)

			b.start()
			got := b.waitForResult().Payload

			code := ""
			if got.Failure != nil {
				code = got.Failure.Code
			}
			if code != test.code {
				t.Fatalf("result = %s %+v, want code %q", got.Outcome, got.Failure, test.code)
			}
			boxed := test.code == "" && !test.host
			if started := b.runner.started(); (started > 0) != test.host {
				t.Errorf("runners on this machine = %d, want one only for a host task", started)
			}
			events := b.engine.happened()
			if ran := len(b.engine.created()) > 0; ran != boxed {
				t.Errorf("containers made = %t, want %t: %v", ran, boxed, events)
			}
			blocked := slices.ContainsFunc(events, func(event string) bool { return strings.HasPrefix(event, "run nft ") })
			if blocked != test.blocked {
				t.Errorf("blocked = %t, want %t: %v", blocked, test.blocked, events)
			}
			b.wantNothingLeft()
		})
	}
}

func TestSupervisorPollsAndClaimsNothingUntilTheBaseImageIsThere(t *testing.T) {
	b := newContainerBench(t, done)
	b.engine.hasImage = false
	b.server.QueueTask("waiting")

	b.start()
	waitFor(t, "the reason", func() bool {
		return b.supervisor.Reason(t.Context()) == "The image tasks run in cannot be had yet, trying again"
	})
	fetches := func() int {
		b.link.mu.Lock()
		defer b.link.mu.Unlock()
		return b.link.fetches
	}
	polled := fetches()
	waitFor(t, "more pulls and polls", func() bool {
		return len(b.engine.happened()) > 2 && fetches() > polled
	})
	if results := b.results(); len(results) != 0 || len(b.engine.created()) != 0 {
		t.Fatalf("results = %v, containers = %v, want no task claimed", results, b.engine.created())
	}

	b.engine.publish()

	if got := b.waitForResult().Payload; got.Outcome != standards.TaskResultV1PayloadOutcomeDone {
		t.Errorf("result = %s %+v, want done", got.Outcome, got.Failure)
	}
	if reason := b.supervisor.Reason(t.Context()); reason != "" {
		t.Errorf("Reason() = %q, want none", reason)
	}
}

func TestSupervisorRefusesToBoxAChatThatKeepsTheBenchWideFolders(t *testing.T) {
	b := newContainerBench(t, done)
	id := b.server.QueueChat("older")
	b.server.HoldSession(id, "session-old")
	held := standards.TaskAssignedV1{Payload: standards.TaskAssignedV1Payload{TaskID: id, ClaimID: "claim-old", Kind: "chat"}}
	if _, err := b.workspaces.Prepare(t.Context(), held); err != nil {
		t.Fatal(err)
	}

	b.start()
	got := b.waitForResult().Payload

	if got.Failure == nil || got.Failure.Code != "runner_error" {
		t.Errorf("result = %s %+v, want failed with runner_error", got.Outcome, got.Failure)
	}
	b.wantNoHostRunner()
	if created := b.engine.created(); len(created) != 0 {
		t.Errorf("containers = %v, want none", created)
	}
}

func TestSupervisorRemovesWhatAnEarlierRunLeftBeforeItsFolder(t *testing.T) {
	b := newContainerBench(t, done)
	task := standards.TaskAssignedV1{Payload: standards.TaskAssignedV1Payload{TaskID: "task-left", ClaimID: "claim-old", Kind: "research"}}
	dir, err := b.workspaces.PrepareBoxed(t.Context(), task)
	if err != nil {
		t.Fatal(err)
	}
	stack, err := b.builder.Build(t.Context(), sandbox.Request{TaskID: "task-left", ClaimID: "claim-old", Dir: dir, Boxed: true})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := stack.CreateRunner(t.Context(), sandbox.RunnerSpec{Script: b.script, Task: dir}); err != nil {
		t.Fatal(err)
	}
	before := len(b.engine.happened())
	folderGone := func() bool { _, err := os.Stat(dir); return os.IsNotExist(err) }
	var early sync.Once
	b.engine.fails = func(step, name string) bool {
		if step == "remove" && folderGone() {
			early.Do(func() { t.Error("the folder went before its containers") })
		}
		return false
	}

	b.start()

	b.wantNothingLeft()
	waitFor(t, "the folder removed", folderGone)
	if len(b.engine.happened()) == before {
		t.Error("nothing was removed")
	}
}

func TestStoppingTheDaemonRemovesABoxedRunAndReportsNothing(t *testing.T) {
	b := newContainerBench(t, untilCancelled)
	b.server.QueueTask("shutdown")
	stop := b.start()
	waitFor(t, "the runner", func() bool { return b.startLine() != nil })

	stop()

	b.wantNothingLeft()
	if results := b.results(); len(results) != 0 {
		t.Errorf("results = %+v, want none", results)
	}
}

func TestAPausedBoxedChatKeepsItsFolderAndNoContainer(t *testing.T) {
	b := newContainerBench(t, func(_ *bufio.Scanner, out io.Writer) int {
		boxSay(out, map[string]any{"type": "ready", "protocol": 1})
		boxSay(out, map[string]any{"type": "idle", "sessionId": "session-boxed"})
		return 0
	})
	id := b.server.QueueChat("pause")

	b.start()
	b.waitForState("resumable")

	b.wantNothingLeft()
	kept, err := b.workspaces.Sessions(t.Context())
	if err != nil || len(kept) != 1 || kept[0].TaskID != id || !kept[0].Boxed {
		t.Fatalf("Sessions() = %+v, %v, want the boxed chat", kept, err)
	}
	if info, err := os.Stat(kept[0].Dir); err != nil || !info.IsDir() {
		t.Errorf("the chat's folder is gone: %v", err)
	}
	ran := kept[0].RanImage
	if ran == "" {
		t.Fatal("the ledger names no image of the run")
	}

	b.server.ResumeChat(id)
	deadline := time.After(30 * time.Second)
	for len(b.stacks.asked()) < 2 {
		select {
		case <-deadline:
			t.Fatalf("stacks asked = %+v, want one for the resume", b.stacks.asked())
		case <-time.After(10 * time.Millisecond):
		}
	}
	if request := b.stacks.asked()[1]; request.EarlierImage != ran || !request.ReusedFolder {
		t.Errorf("the resume asked %+v, want the reused folder and the image %s", request, ran)
	}
}
