package sandbox_test

import (
	"context"
	"errors"
	"net/netip"
	"slices"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	runnerName = network + ".task.runner"
	holderName = network + ".task.holder"
	storeName  = network + ".task.store"
)

// boxedHarness is a harness whose engine answers what the steps of the block
// print. Its hooks are set before it is used.
type boxedHarness struct {
	*harness

	resolvConf string
	// failing answers the failure of the step of the block in the container of
	// that name, where step is read, put or list.
	failing func(container, step string) error
	// listed changes what nft lists.
	listed func(table string) string

	tables map[string]string
}

func newBoxedHarness() *boxedHarness {
	h := &boxedHarness{harness: newHarness(), resolvConf: "nameserver 127.0.0.11\n# ExtServers: [host(192.0.2.1)]\n", tables: map[string]string{}}
	h.engine.output = h.answer
	h.builder.HostAddresses = func() ([]netip.Addr, error) { return []netip.Addr{netip.MustParseAddr("203.0.113.9")}, nil }
	return h
}

func (h *boxedHarness) answer(spec docker.ContainerSpec) (string, error) {
	step := "read"
	switch {
	case spec.Entrypoint[0] == "sh":
		step = "put"
		h.tables[spec.Namespace] = spec.Command[len(spec.Command)-1]
	case spec.Entrypoint[0] == "nft":
		step = "list"
	}
	h.log.add("%s %s", step, spec.Name)
	if h.failing != nil {
		if err := h.failing(spec.Name, step); err != nil {
			return "", err
		}
	}
	switch step {
	case "read":
		return h.resolvConf, nil
	case "list":
		table := h.tables[spec.Namespace]
		if h.listed != nil {
			table = h.listed(table)
		}
		return table, nil
	}
	return "", nil
}

func (h *boxedHarness) build(t *testing.T, request sandbox.Request) (*sandbox.Stack, error) {
	t.Helper()

	request.TaskID, request.ClaimID, request.Boxed = taskID, "claim-1", true
	if request.Dir == "" {
		request.Dir = t.TempDir()
	}
	return h.builder.Build(t.Context(), request)
}

func runnerSpec(script string) sandbox.RunnerSpec {
	return sandbox.RunnerSpec{
		Env: []string{"A=b"}, Script: script, Task: "/h/clone", Mailbox: "/h/mailbox",
		Hooks: "/h/hooks", Token: "/h/token", Mission: "/h/mission",
	}
}

func createRunner(t *testing.T, stack *sandbox.Stack) {
	t.Helper()

	if _, err := stack.CreateRunner(t.Context(), runnerSpec("/h/runner/abc/runner.mjs")); err != nil {
		t.Fatal(err)
	}
}

// events are the log's entries that start with one of prefixes.
func (h *boxedHarness) events(prefixes ...string) []string {
	return slices.DeleteFunc(h.log.all(), func(event string) bool {
		return !slices.ContainsFunc(prefixes, func(prefix string) bool { return strings.HasPrefix(event, prefix) })
	})
}

func TestBoxedStackBlocksTheNamespaceBeforeTheRunnerIsInIt(t *testing.T) {
	h := newBoxedHarness()

	stack, err := h.build(t, sandbox.Request{})
	if err != nil {
		t.Fatal(err)
	}
	createRunner(t, stack)

	want := []string{
		"create container " + holderName,
		"start " + holderName,
		"create container " + holderName + ".nft",
		"read " + holderName + ".nft",
		"create container " + holderName + ".nft",
		"put " + holderName + ".nft",
		"create container " + holderName + ".nft",
		"list " + holderName + ".nft",
		"create container " + runnerName,
	}
	got := h.events("create container "+holderName, "start "+holderName, "read ", "put ", "list ", "create container "+runnerName)
	got = slices.DeleteFunc(got, func(event string) bool { return event == "start "+holderName+".nft" })
	got = slices.CompactFunc(got, func(a, b string) bool { return a == b })
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("order (-want +got):\n%s", diff)
	}

	holder, runner := h.engine.spec(t, holderName), h.engine.spec(t, runnerName)
	if holder.Network != network || len(holder.CapAdd) != 0 || holder.Image != h.engine.images[releaseBase].ID {
		t.Errorf("holder = %+v, want the base image on the task network with no capability", holder)
	}
	if runner.Namespace != h.engine.id(holderName) || runner.Network != "" || len(runner.CapAdd) != 0 || !runner.Unlogged {
		t.Errorf("runner = %+v, want it in the holder's namespace with no capability and no engine log", runner)
	}
	for _, spec := range h.engine.specs {
		if len(spec.CapAdd) > 0 && (!strings.HasSuffix(spec.Name, ".nft") || !slices.Equal(spec.CapAdd, []string{"NET_ADMIN"}) || spec.Namespace == "") {
			t.Errorf("%s adds %v, want only a helper with NET_ADMIN", spec.Name, spec.CapAdd)
		}
	}
	containers, _ := h.engine.held()
	if diff := cmp.Diff([]string{runnerName, holderName}, containers, cmp.Transformer("sorted", func(s []string) []string { return slices.Sorted(slices.Values(s)) })); diff != "" {
		t.Errorf("containers left running (-want +got):\n%s", diff)
	}
}

func TestBoxedRunnerSeesOnlyItsOwnFoldersAndTheStore(t *testing.T) {
	h := newBoxedHarness()
	stack, err := h.build(t, sandbox.Request{Repository: "Owner/Repo", Dir: repository(t, map[string]string{"README.md": "hello"})})
	if err != nil {
		t.Fatal(err)
	}
	createRunner(t, stack)

	const store = "dash-pnpm-store-owner-repo-65e817eec8cd71ed"
	runner := h.engine.spec(t, runnerName)
	want := []docker.Mount{
		{Type: docker.BindMount, Source: "/h/clone", Target: "/workspace"},
		{Type: docker.BindMount, Source: "/h/mailbox", Target: "/run/dash/agentic"},
		{Type: docker.BindMount, Source: "/h/hooks", Target: "/run/dash/state"},
		{Type: docker.BindMount, Source: "/h/token", Target: "/run/dash/token", ReadOnly: true},
		{Type: docker.BindMount, Source: "/h/runner/abc", Target: "/opt/dash/runner", ReadOnly: true},
		{Type: docker.VolumeMount, Source: store, Target: "/opt/dash/pnpm-store"},
		{Type: docker.BindMount, Source: "/h/mission", Target: "/run/dash/mission", ReadOnly: true},
	}
	if diff := cmp.Diff(want, runner.Mounts); diff != "" {
		t.Errorf("mounts (-want +got):\n%s", diff)
	}
	got := []string{strings.Join(runner.Entrypoint, " "), strings.Join(runner.Command, " "), runner.WorkingDir, strings.Join(runner.Env, " ")}
	if diff := cmp.Diff([]string{"node", "/opt/dash/runner/runner.mjs", "/workspace", "A=b"}, got); diff != "" {
		t.Errorf("runner (-want +got):\n%s", diff)
	}

	first := h.engine.spec(t, storeName)
	if first.Image != h.engine.images[releaseBase].ID || first.Network != "none" {
		t.Errorf("store container = %+v, want one of the base image with no network", first)
	}
	if events := h.events("create volume", "create container "+storeName, "create container "+runnerName); len(events) != 3 ||
		events[0] != "create volume "+store {
		t.Errorf("events = %v, want the volume made and first mounted before the runner", events)
	}
}

func TestBoxedTasksShareAStoreOnlyWithinTheirRepository(t *testing.T) {
	stores := map[string]string{}
	for _, name := range []string{"", "owner/repo", "Owner/REPO", "owner/other", "owner-repo/x", "owner/repo-x"} {
		h := newBoxedHarness()
		stack, err := h.build(t, sandbox.Request{Repository: name, Dir: repository(t, map[string]string{"README.md": "hello"})})
		if err != nil {
			t.Fatal(err)
		}
		createRunner(t, stack)

		for _, mount := range h.engine.spec(t, runnerName).Mounts {
			if mount.Target == sandbox.StoreMount {
				stores[name] = mount.Source
			}
		}
		if name == "" && len(h.events("create volume", "create container "+storeName)) != 0 {
			t.Error("a task with no repository was given a volume")
		}
	}

	if _, shared := stores[""]; shared {
		t.Errorf("a task with no repository mounts %s, want no shared store", stores[""])
	}
	if stores["owner/repo"] != stores["Owner/REPO"] || !strings.HasPrefix(stores["owner/repo"], "dash-pnpm-store-owner-repo-") {
		t.Errorf("stores = %v, want one store for a repository whatever its case", stores)
	}
	distinct := map[string]bool{}
	for _, store := range stores {
		distinct[store] = true
	}
	if len(distinct) != 4 {
		t.Errorf("stores = %v, want one for each of the four repositories", stores)
	}
}

func TestBoxedRunnerIsNotCreatedWithoutItsStore(t *testing.T) {
	h := newBoxedHarness()
	h.engine.volumeErr = errors.New("no room")

	stack, err := h.build(t, sandbox.Request{Repository: "owner/repo", Dir: repository(t, map[string]string{"README.md": "hello"})})
	if err == nil {
		_, err = stack.CreateRunner(t.Context(), runnerSpec("/h/runner/abc/runner.mjs"))
	}

	if err == nil || len(h.events("create container "+runnerName)) != 0 {
		t.Errorf("CreateRunner() = %v, events %v, want a failure and no runner", err, h.events("create"))
	}
}

func TestBoxedStackPutsEveryServiceBehindTheBlockUnderItsName(t *testing.T) {
	h := newBoxedHarness()
	request := sandbox.Request{Repository: "owner/repo", Dir: repository(t, map[string]string{".dash/stack.yaml": twoServices})}

	stack, err := h.build(t, request)
	if err != nil {
		t.Fatal(err)
	}
	if err := stack.AddService(t.Context(), standards.StackService{Name: "queue", Image: "rabbitmq", Port: 5672}); err != nil {
		t.Fatal(err)
	}

	for _, service := range []string{"db", "cache", "queue"} {
		holder, spec := h.engine.spec(t, network+".net."+service), h.engine.spec(t, network+"."+service)
		if !slices.Equal(holder.Aliases, []string{service}) || holder.Network != network {
			t.Errorf("holder of %s = %+v, want the service's name on the task network", service, holder)
		}
		if spec.Namespace != h.engine.id(holder.Name) || spec.Network != "" || len(spec.Aliases) != 0 || slices.Contains(spec.CapAdd, "NET_ADMIN") {
			t.Errorf("%s = %+v, want it in its holder's namespace", service, spec)
		}
		events := h.events("list "+network+".net."+service+".nft", "create container "+network+"."+service)
		if len(events) != 2 || !strings.HasPrefix(events[0], "list ") {
			t.Errorf("%s: %v, want the check before the service is created", service, events)
		}
	}
}

func TestBoxedStackWithTheLocalNetworkHasNoBlock(t *testing.T) {
	h := newBoxedHarness()
	request := sandbox.Request{LocalNetwork: true, Repository: "owner/repo", Dir: repository(t, map[string]string{".dash/stack.yaml": twoServices})}

	stack, err := h.build(t, request)
	if err != nil {
		t.Fatal(err)
	}
	createRunner(t, stack)

	if runner := h.engine.spec(t, runnerName); runner.Network != network || runner.Namespace != "" {
		t.Errorf("runner = %+v, want it on the task network", runner)
	}
	if db := h.engine.spec(t, dbName); db.Network != network || !slices.Equal(db.Aliases, []string{"db"}) {
		t.Errorf("db = %+v, want it on the task network under its name", db)
	}
	if steps := h.events("read ", "put ", "list "); len(steps) != 0 {
		t.Errorf("steps of a block = %v, want none", steps)
	}
}

func TestBoxedStackFailsWhenTheBlockCannotBePutIn(t *testing.T) {
	broken := errors.New("broken")
	cases := map[string]func(h *boxedHarness){
		"the holder cannot be created": func(h *boxedHarness) {
			h.engine.creating = func(_ context.Context, name string) {
				if name == holderName {
					h.engine.createErr = &docker.Error{Op: "create container", Message: "no"}
				}
			}
		},
		"the holder cannot be started": func(h *boxedHarness) {
			h.engine.startErr = func(name string) error {
				if name == holderName {
					return broken
				}
				return nil
			}
		},
		"the DNS servers cannot be read": func(h *boxedHarness) { h.failing = failingStep("read", broken) },
		"a DNS server is no address":     func(h *boxedHarness) { h.resolvConf = "# ExtServers: [evil]\n" },
		"the ranges cannot be read":      func(h *boxedHarness) { h.engine.subnetErr = broken },
		"this machine cannot be read": func(h *boxedHarness) {
			h.builder.HostAddresses = func() ([]netip.Addr, error) { return nil, broken }
		},
		"nft fails":             func(h *boxedHarness) { h.failing = failingStep("put", broken) },
		"the check cannot look": func(h *boxedHarness) { h.failing = failingStep("list", broken) },
		"the check sees no block": func(h *boxedHarness) {
			h.listed = func(string) string { return "table inet dash {\n}\n" }
		},
		"a helper exits with an error": func(h *boxedHarness) { h.engine.exitCode = 1 },
	}
	for name, setup := range cases {
		t.Run(name, func(t *testing.T) {
			h := newBoxedHarness()
			setup(h)

			_, err := h.build(t, sandbox.Request{})

			var failure *sandbox.Error
			if !errors.As(err, &failure) || failure.Code != sandbox.CodeNetworkFailed {
				t.Errorf("Build() = %v, want the code %s", err, sandbox.CodeNetworkFailed)
			}
			wantNothingLeft(t, h.engine)
			if events := h.events("create container " + runnerName); len(events) != 0 {
				t.Errorf("the runner was created: %v", events)
			}
		})
	}
}

func failingStep(step string, err error) func(string, string) error {
	return func(_, at string) error {
		if at == step {
			return err
		}
		return nil
	}
}

func TestAServiceWhoseBlockFailsIsNotStarted(t *testing.T) {
	h := newBoxedHarness()
	stack, err := h.build(t, sandbox.Request{})
	if err != nil {
		t.Fatal(err)
	}
	h.failing = failingStep("put", errors.New("broken"))

	err = stack.AddService(t.Context(), standards.StackService{Name: "queue", Image: "rabbitmq", Port: 5672})

	var failure *sandbox.Error
	if !errors.As(err, &failure) || failure.Code != sandbox.CodeNetworkFailed {
		t.Errorf("AddService() = %v, want the code %s", err, sandbox.CodeNetworkFailed)
	}
	containers, _ := h.engine.held()
	if !slices.Equal(containers, []string{holderName}) {
		t.Errorf("containers = %v, want only the runner's holder", containers)
	}
	if events := h.events("create container " + network + ".queue"); len(events) != 0 {
		t.Errorf("the service was created: %v", events)
	}
	if err := stack.Remove(t.Context()); err != nil {
		t.Fatal(err)
	}
	wantNothingLeft(t, h.engine)
}
