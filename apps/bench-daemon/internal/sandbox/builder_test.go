package sandbox_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	releaseBase = "ghcr.io/good-ground-collective/dash-bench-sandbox:bench-daemon-v1.2.3"
	taskID      = "task-1"
	network     = "dash-task-task-1"
	dbName      = network + ".db"
	cacheName   = network + ".cache"
	probeName   = network + ".probe.cache"
	secret      = "fake-stack-secret"

	twoServices = `image: ghcr.io/good-ground-collective/dash-bench-sandbox
services:
  default:
    - name: db
      image: postgres:18-alpine
      port: 5432
      command: [postgres, -c, ` + secret + `]
      env: {POSTGRES_PASSWORD: ` + secret + `, A: b}
      healthCheck: {command: [pg_isready]}
    - name: cache
      image: redis:8-alpine
      port: 6379
  optional:
    - name: queue
      image: rabbitmq
      port: 5672
`
)

type harness struct {
	log     *journal
	engine  *fakeEngine
	records *fakeRecorder
	builder *sandbox.Builder
}

func newHarness() *harness {
	log := &journal{}
	engine := newFakeEngine(log)
	records := &fakeRecorder{log: log}
	return &harness{log: log, engine: engine, records: records, builder: &sandbox.Builder{
		Engine:     engine,
		Records:    records,
		Caps:       func() (sandbox.Caps, error) { return sandbox.Caps{CPUs: 16, MemoryBytes: 1 << 30, PIDs: 100}, nil },
		Version:    "1.2.3",
		HealthPoll: time.Millisecond,
	}}
}

// repository makes a clone holding the files, by slash path.
func repository(t *testing.T, files map[string]string) string {
	t.Helper()

	dir := t.TempDir()
	for name, content := range files {
		write(t, dir, name, content)
	}
	return dir
}

func write(t *testing.T, dir, name, content string) {
	t.Helper()

	path := filepath.Join(dir, name)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func request(dir string) sandbox.Request {
	return sandbox.Request{TaskID: taskID, ClaimID: "claim-1", Repository: "Owner/Name", Dir: dir}
}

func stackRepository(t *testing.T, stack string) string {
	t.Helper()
	return repository(t, map[string]string{standards.StackFilePath: stack})
}

func wantCode(t *testing.T, err error, code string) *sandbox.Error {
	t.Helper()

	var failure *sandbox.Error
	if !errors.As(err, &failure) || failure.Code != code {
		t.Fatalf("error = %v, want a sandbox error with code %q", err, code)
	}
	return failure
}

func TestATaskWithNoRepositoryGetsTheBaseAndNoServices(t *testing.T) {
	h := newHarness()
	dir := stackRepository(t, twoServices)

	stack, err := h.builder.Build(t.Context(), sandbox.Request{TaskID: taskID, ClaimID: "claim-1", Dir: dir})

	if err != nil {
		t.Fatalf("Build() failed: %v", err)
	}
	base, _ := h.engine.InspectImage(t.Context(), releaseBase)
	if stack.Network != network || stack.Image != base.ID || len(stack.Optional) != 0 {
		t.Errorf("Build() = %s, %s, %v, want %s, the base and no services", stack.Network, stack.Image, stack.Optional, network)
	}
	containers, networks := h.engine.held()
	if len(containers) != 0 || !slices.Equal(networks, []string{network}) {
		t.Errorf("held %v and %v, want the network alone", containers, networks)
	}
}

func TestARepositoryWithNoStackFileGetsTheBaseAlreadyHere(t *testing.T) {
	h := newHarness()
	held := h.engine.hold(releaseBase, nil)

	stack, err := h.builder.Build(t.Context(), request(repository(t, nil)))

	if err != nil || stack.Image != held.ID || h.log.count("pull") != 0 {
		t.Errorf("Build() = %v, %v after %v, want the base that is here, unpulled", stack, err, h.log.all())
	}
}

func TestDefaultServicesAreRecordedThenCreatedCappedAndHardened(t *testing.T) {
	h := newHarness()
	h.engine.hold("postgres:18-alpine", nil)

	stack, err := h.builder.Build(t.Context(), request(stackRepository(t, twoServices)))

	if err != nil {
		t.Fatalf("Build() failed: %v", err)
	}
	want := []string{
		"forget task-1",
		"pull " + releaseBase,
		"record network " + network,
		"create network " + network,
		"pull postgres:18-alpine",
		"record container " + dbName,
		"create container " + dbName,
		"start " + dbName,
		"pull redis:8-alpine",
		"record container " + cacheName,
		"create container " + cacheName,
		"start " + cacheName,
		"record container " + probeName,
		"create container " + probeName,
		"start " + probeName,
		"remove container " + probeName,
	}
	if diff := cmp.Diff(want, h.log.all()); diff != "" {
		t.Errorf("events (-want +got):\n%s", diff)
	}
	if len(stack.Optional) != 1 || stack.Optional[0].Name != "queue" {
		t.Errorf("Optional = %v, want the queue", stack.Optional)
	}

	labels := map[string]string{"dash.bench-daemon": "1", "dash.task-id": taskID, "dash.claim-id": "claim-1"}
	limits := docker.Limits{NanoCPUs: 8e9, MemoryBytes: 1 << 30, PIDs: 100}
	db := h.engine.spec(t, dbName)
	postgres, _ := h.engine.InspectImage(t.Context(), "postgres:18-alpine")
	wantDB := docker.ContainerSpec{
		Name: dbName, Image: postgres.ID, Command: []string{"postgres", "-c", secret},
		Env: []string{"A=b", "POSTGRES_PASSWORD=" + secret}, Labels: labels, Network: network, Aliases: []string{"db"},
		Limits: limits, CapAdd: []string{"CHOWN", "SETUID", "SETGID"},
		Health: &docker.HealthCheck{Test: []string{"CMD", "pg_isready"}, Interval: 2 * time.Second, Timeout: 5 * time.Second, Retries: 30},
	}
	if diff := cmp.Diff(wantDB, db); diff != "" {
		t.Errorf("database container (-want +got):\n%s", diff)
	}

	probe := h.engine.spec(t, probeName)
	base, _ := h.engine.InspectImage(t.Context(), releaseBase)
	if probe.Image != base.ID || len(probe.CapAdd) != 0 || probe.Limits != limits || probe.Network != network || !cmp.Equal(probe.Labels, labels) {
		t.Errorf("probe = %+v, want the base, no capability, the caps, the network and the labels", probe)
	}
	if !slices.Equal(probe.Entrypoint, []string{"node"}) || !slices.Equal(probe.Command[2:], []string{"cache", "6379"}) {
		t.Errorf("probe runs %v %v, want node connecting to cache:6379", probe.Entrypoint, probe.Command)
	}
}

func TestAnImageInTheStackFileIsAlwaysPulled(t *testing.T) {
	h := newHarness()
	h.engine.hold("node:latest", nil)

	_, err := h.builder.Build(t.Context(), request(stackRepository(t, "image: node\n")))

	if err != nil || h.log.count("pull node:latest") != 1 {
		t.Errorf("Build() = %v after %v, want node pulled though it is here", err, h.log.all())
	}
}

func TestAnInvalidStackFileFailsWithItsProblems(t *testing.T) {
	outside := repository(t, map[string]string{"stack.yaml": "image: node\n"})
	cases := []struct {
		name  string
		setup func(t *testing.T, dir string)
		want  string
	}{
		{"refused by the reader", func(t *testing.T, dir string) { write(t, dir, standards.StackFilePath, "services: 3\n") }, "services: "},
		{"too large", func(t *testing.T, dir string) {
			write(t, dir, standards.StackFilePath, "image: node\n#"+strings.Repeat("a", standards.StackFileMaxBytes))
		}, "larger than"},
		{"a link", func(t *testing.T, dir string) {
			symlink(t, filepath.Join(outside, "stack.yaml"), dir, standards.StackFilePath)
		}, "not a plain file"},
		{"under a linked folder", func(t *testing.T, dir string) {
			write(t, dir, "real/stack.yaml", "image: node\n")
			symlink(t, "real", dir, ".dash")
		}, "not a plain file"},
		{"a pipe", func(t *testing.T, dir string) { pipe(t, dir, standards.StackFilePath) }, "not a plain file"},
		{"a folder", func(t *testing.T, dir string) { write(t, dir, standards.StackFilePath+"/x", "") }, "not a plain file"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h := newHarness()
			dir := t.TempDir()
			tc.setup(t, dir)

			_, err := h.builder.Build(t.Context(), request(dir))

			failure := wantCode(t, err, sandbox.CodeStackFileInvalid)
			if !strings.Contains(failure.Message, tc.want) {
				t.Errorf("message = %q, want it to say %q", failure.Message, tc.want)
			}
			wantNothingLeft(t, h.engine)
			if h.log.count("pull") != 0 || h.log.count("create") != 0 {
				t.Errorf("events = %v, want nothing pulled or created", h.log.all())
			}
		})
	}
}

func TestAFailedPullIsAnImageFailureThatNamesNoValueOfTheStackFile(t *testing.T) {
	refused := &docker.Error{Op: "pull image", Message: "manifest for " + secret + " unknown"}
	cases := []struct {
		name, stack, ref, want string
	}{
		{"the stack's image", "image: " + secret + "\n", secret + ":latest", "the image of the stack file could not be pulled"},
		{"a service's image", "image: node\nservices:\n  default:\n    - {name: db, image: " + secret + ", port: 1}\n", secret + ":latest", "the image of service db could not be pulled"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h := newHarness()
			h.engine.pullErrs[tc.ref] = refused

			_, err := h.builder.Build(t.Context(), request(stackRepository(t, tc.stack)))

			if failure := wantCode(t, err, sandbox.CodeImageFailed); failure.Message != tc.want || strings.Contains(err.Error(), secret) {
				t.Errorf("error = %q, want %q", err, tc.want)
			}
			wantNothingLeft(t, h.engine)
		})
	}
}

func TestAnEngineThatIsGoneIsNoFaultOfTheRepository(t *testing.T) {
	h := newHarness()
	h.engine.pullErrs["node:latest"] = docker.ErrUnavailable

	_, err := h.builder.Build(t.Context(), request(stackRepository(t, "image: node\n")))

	wantCode(t, err, "")
}

func TestTheBaseImage(t *testing.T) {
	missing := &docker.Error{Op: "pull image", Message: "manifest unknown"}

	t.Run("a release ignores the development image", func(t *testing.T) {
		h := newHarness()
		h.builder.DevelopmentImage = "node:24-alpine"

		if err := h.builder.EnsureBase(t.Context()); err != nil || h.log.count("pull "+releaseBase) != 1 {
			t.Errorf("EnsureBase() = %v after %v, want the release's image", err, h.log.all())
		}
	})
	t.Run("one that cannot be pulled is unavailable", func(t *testing.T) {
		h := newHarness()
		h.engine.pullErrs[releaseBase] = missing

		if err := h.builder.EnsureBase(t.Context()); !errors.Is(err, sandbox.ErrBaseUnavailable) {
			t.Errorf("EnsureBase() = %v, want ErrBaseUnavailable", err)
		}
		_, err := h.builder.Build(t.Context(), request(repository(t, nil)))
		if wantCode(t, err, sandbox.CodeImageFailed); !errors.Is(err, sandbox.ErrBaseUnavailable) {
			t.Errorf("Build() = %v, want ErrBaseUnavailable", err)
		}
		wantNothingLeft(t, h.engine)
	})
	t.Run("two that ask at once share one pull", func(t *testing.T) {
		h := newHarness()
		pulling, finish := make(chan struct{}, 2), make(chan struct{})
		h.engine.pulling = func(context.Context, string) error {
			pulling <- struct{}{}
			<-finish
			return nil
		}
		errs := make(chan error, 2)
		for range 2 {
			go func() { errs <- h.builder.EnsureBase(t.Context()) }()
		}

		<-pulling
		close(finish)

		if err := errors.Join(<-errs, <-errs); err != nil || h.log.count("pull "+releaseBase) != 1 {
			t.Errorf("EnsureBase() twice = %v after %v, want one pull", err, h.log.all())
		}
	})
	t.Run("a repository's own bad image is not an unavailable base", func(t *testing.T) {
		h := newHarness()
		h.engine.pullErrs["node:latest"] = missing

		_, err := h.builder.Build(t.Context(), request(stackRepository(t, "image: node\n")))

		if errors.Is(err, sandbox.ErrBaseUnavailable) {
			t.Errorf("Build() = %v, want no ErrBaseUnavailable", err)
		}
	})
	t.Run("a development build without the variable names it", func(t *testing.T) {
		h := newHarness()
		h.builder.Version = "dev"

		err := h.builder.EnsureBase(t.Context())

		if !errors.Is(err, sandbox.ErrBaseUnavailable) || !strings.Contains(err.Error(), "BENCH_DAEMON_SANDBOX_IMAGE") {
			t.Errorf("EnsureBase() = %v, want ErrBaseUnavailable naming the variable", err)
		}
	})
	t.Run("a development image may be only local", func(t *testing.T) {
		h := newHarness()
		h.builder.Version, h.builder.DevelopmentImage = "dev", "local-base"
		h.engine.hold("local-base:latest", nil)

		if err := h.builder.EnsureBase(t.Context()); err != nil || h.log.count("pull") != 0 {
			t.Errorf("EnsureBase() = %v after %v, want the local image", err, h.log.all())
		}
	})
}

func TestAServiceThatDoesNotBecomeHealthyFailsTheStack(t *testing.T) {
	stopped := docker.Container{Status: "exited", ExitCode: 3}
	cases := []struct {
		name  string
		state func(spec docker.ContainerSpec) docker.Container
		limit time.Duration
		want  string
	}{
		{"its check fails", func(docker.ContainerSpec) docker.Container {
			return docker.Container{Running: true, Health: "unhealthy"}
		}, 0, "service db failed its health check"},
		{"it exits", func(docker.ContainerSpec) docker.Container { return stopped }, 0, "service db exited with code 3 before it was healthy"},
		{"it runs out of time", func(docker.ContainerSpec) docker.Container {
			return docker.Container{Running: true, Health: "starting"}
		}, 20 * time.Millisecond, "service db was not healthy in time"},
		{"its port never answers", func(spec docker.ContainerSpec) docker.Container {
			if isProbe(spec) {
				return docker.Container{Status: "running", Running: true}
			}
			return healthyState(spec)
		}, 20 * time.Millisecond, "service cache was not healthy in time"},
		{"it exits while probed", func(spec docker.ContainerSpec) docker.Container {
			switch {
			case isProbe(spec):
				return docker.Container{Status: "running", Running: true}
			case spec.Health == nil:
				return stopped
			}
			return healthyState(spec)
		}, 0, "service cache exited with code 3 before it was healthy"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h := newHarness()
			h.engine.started, h.builder.HealthLimit = tc.state, tc.limit

			_, err := h.builder.Build(t.Context(), request(stackRepository(t, twoServices)))

			if failure := wantCode(t, err, sandbox.CodeServiceUnhealthy); failure.Message != tc.want {
				t.Errorf("message = %q, want %q", failure.Message, tc.want)
			}
			wantNothingLeft(t, h.engine)
		})
	}
}

func TestARefusedServiceContainerKeepsItsCommandOutOfTheError(t *testing.T) {
	h := newHarness()
	h.engine.createErr = &docker.Error{Op: "create container", Message: "cannot run " + secret}

	_, err := h.builder.Build(t.Context(), request(stackRepository(t, twoServices)))

	wantCode(t, err, sandbox.CodeServiceUnhealthy)
	if strings.Contains(err.Error(), secret) {
		t.Errorf("error = %q, want no value of the stack file", err)
	}
	wantNothingLeft(t, h.engine)
}

func TestADiscardedLimitFailsTheStack(t *testing.T) {
	cases := []struct {
		warning string
		fails   bool
	}{
		{"Your kernel does not support pids limit capabilities. Pids Limit Discarded.", true},
		{"Your kernel does not support memory limit capabilities or the cgroup is not mounted. Limitation discarded.", true},
		{"Your kernel does not support swap limit capabilities or the cgroup is not mounted. Memory limited without swap.", false},
		{"The requested image's platform (linux/amd64) does not match the detected host platform", false},
	}
	for _, tc := range cases {
		t.Run(tc.warning, func(t *testing.T) {
			h := newHarness()
			h.engine.warnings = []string{tc.warning}

			_, err := h.builder.Build(t.Context(), request(stackRepository(t, twoServices)))

			if (err != nil) != tc.fails {
				t.Fatalf("Build() = %v, want failure %v", err, tc.fails)
			}
			if tc.fails {
				wantCode(t, err, "")
				wantNothingLeft(t, h.engine)
				if h.log.count("start") != 0 {
					t.Errorf("events = %v, want nothing started", h.log.all())
				}
			}
		})
	}
}

func TestNothingIsCreatedThatCannotBeRecorded(t *testing.T) {
	h := newHarness()
	h.records.recordErr = errors.New("the ledger holds no entry")

	_, err := h.builder.Build(t.Context(), request(stackRepository(t, twoServices)))

	if err == nil || h.log.count("create") != 0 {
		t.Errorf("Build() = %v after %v, want a failure and nothing created", err, h.log.all())
	}
}

func TestACancelStopsTheBuildAndTearsItDown(t *testing.T) {
	cases := []struct {
		name  string
		setup func(h *harness, cancel context.CancelFunc) (stack string)
	}{
		{"in a pull", func(h *harness, cancel context.CancelFunc) string {
			h.engine.pulling = func(ctx context.Context, ref string) error {
				if ref != "redis:8-alpine" {
					return nil
				}
				cancel()
				<-ctx.Done()
				return ctx.Err()
			}
			return twoServices
		}},
		{"in a build", func(h *harness, cancel context.CancelFunc) string {
			h.engine.building = func(ctx context.Context) error {
				cancel()
				<-ctx.Done()
				return ctx.Err()
			}
			return "dockerfile: Dockerfile\n"
		}},
		{"in a health wait", func(h *harness, cancel context.CancelFunc) string {
			h.engine.started = func(docker.ContainerSpec) docker.Container {
				cancel()
				return docker.Container{Running: true, Health: "starting"}
			}
			return twoServices
		}},
		{"while the network is created", func(h *harness, cancel context.CancelFunc) string {
			h.engine.creating = func(context.Context, string) { cancel() }
			return twoServices
		}},
		{"while a container is created", func(h *harness, cancel context.CancelFunc) string {
			h.engine.creating = func(_ context.Context, name string) {
				if name == dbName {
					cancel()
				}
			}
			return twoServices
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h := newHarness()
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			stack := tc.setup(h, cancel)
			dir := repository(t, map[string]string{standards.StackFilePath: stack, "Dockerfile": "FROM scratch\n"})

			_, err := h.builder.Build(ctx, request(dir))

			if !errors.Is(err, context.Canceled) {
				t.Errorf("Build() = %v, want the cancel", err)
			}
			wantNothingLeft(t, h.engine)
		})
	}
}

func TestRemoveTakesContainersThenTheNetworkAndLeavesOthersAlone(t *testing.T) {
	h := newHarness()
	ctx := t.Context()
	foreign := []docker.ContainerSpec{
		{Name: network + ".stranger"},
		{Name: "other-task", Labels: map[string]string{"dash.bench-daemon": "1", "dash.task-id": "task-2"}},
		{Name: "unmarked", Labels: map[string]string{"dash.task-id": taskID}},
	}
	for _, spec := range foreign {
		if _, err := h.engine.CreateContainer(ctx, spec); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := h.engine.CreateNetwork(ctx, docker.NetworkSpec{Name: "foreign"}); err != nil {
		t.Fatal(err)
	}
	stack, err := h.builder.Build(ctx, request(stackRepository(t, twoServices)))
	if err != nil {
		t.Fatalf("Build() failed: %v", err)
	}
	before := len(h.log.all())
	h.engine.conflicts = 2

	if err := h.builder.Release(ctx, stack); err != nil {
		t.Fatalf("Release() failed: %v", err)
	}
	if err := stack.Remove(ctx); err != nil {
		t.Fatalf("Remove() a second time failed: %v", err)
	}

	want := []string{
		"remove container " + dbName, "remove container " + cacheName, "remove network " + network,
		"forget task-1", "forget task-1",
	}
	if diff := cmp.Diff(want, h.log.all()[before:]); diff != "" {
		t.Errorf("events (-want +got):\n%s", diff)
	}
	containers, networks := h.engine.held()
	if !slices.Equal(containers, []string{network + ".stranger", "other-task", "unmarked"}) || !slices.Equal(networks, []string{"foreign"}) {
		t.Errorf("left %v and %v, want only what is not the task's", containers, networks)
	}
}

func TestRemoveKeepsTheRecordWhenSomethingStays(t *testing.T) {
	h := newHarness()
	stack, err := h.builder.Build(t.Context(), request(stackRepository(t, twoServices)))
	if err != nil {
		t.Fatalf("Build() failed: %v", err)
	}
	forgotten := h.log.count("forget")
	h.engine.removeErr = docker.ErrUnavailable

	err = stack.Remove(t.Context())

	if !errors.Is(err, docker.ErrUnavailable) || h.log.count("forget") != forgotten {
		t.Errorf("Remove() = %v after %v, want the failure and the record kept", err, h.log.all())
	}
}

func TestBuildRemovesWhatAnEarlierRunLeft(t *testing.T) {
	h := newHarness()
	dir := stackRepository(t, twoServices)
	if _, err := h.builder.Build(t.Context(), request(dir)); err != nil {
		t.Fatalf("Build() failed: %v", err)
	}

	_, err := h.builder.Build(t.Context(), request(dir))

	containers, networks := h.engine.held()
	if err != nil || len(containers) != 2 || len(networks) != 1 {
		t.Errorf("Build() again = %v, leaving %v and %v, want one stack", err, containers, networks)
	}
}

func queue() standards.StackService {
	return standards.StackService{Name: "queue", Image: "rabbitmq", Port: 5672}
}

func TestStartServiceStartsAServiceOnceUnderConcurrentCalls(t *testing.T) {
	h := newHarness()
	stack, err := h.builder.Build(t.Context(), request(repository(t, nil)))
	if err != nil {
		t.Fatalf("Build() failed: %v", err)
	}
	done := make(chan error)
	for range 4 {
		go func() { done <- stack.StartService(t.Context(), queue()) }()
	}

	for range 4 {
		if err := <-done; err != nil {
			t.Errorf("StartService() failed: %v", err)
		}
	}

	if got := h.log.count("create container " + network + ".queue"); got != 1 {
		t.Errorf("created the service %d times, want once", got)
	}
}

func TestRemoveStopsAServiceBeingStartedAndNothingIsCreatedAfterwards(t *testing.T) {
	h := newHarness()
	stack, err := h.builder.Build(t.Context(), request(repository(t, nil)))
	if err != nil {
		t.Fatalf("Build() failed: %v", err)
	}
	waiting := make(chan struct{})
	h.engine.started = func(spec docker.ContainerSpec) docker.Container {
		if isProbe(spec) {
			close(waiting)
			return docker.Container{Status: "running", Running: true}
		}
		return healthyState(spec)
	}
	started := make(chan error, 1)
	go func() { started <- stack.StartService(t.Context(), queue()) }()
	<-waiting

	removed := stack.Remove(t.Context())

	if err := <-started; !errors.Is(err, context.Canceled) || removed != nil {
		t.Errorf("StartService() = %v and Remove() = %v, want the start stopped", err, removed)
	}
	wantNothingLeft(t, h.engine)
	if err := stack.StartService(t.Context(), queue()); !errors.Is(err, sandbox.ErrRemoving) {
		t.Errorf("StartService() after Remove = %v, want ErrRemoving", err)
	}
	wantNothingLeft(t, h.engine)
}

func TestAServiceThatFailsMidTaskIsRemovedAlone(t *testing.T) {
	h := newHarness()
	stack, err := h.builder.Build(t.Context(), request(stackRepository(t, twoServices)))
	if err != nil {
		t.Fatalf("Build() failed: %v", err)
	}
	h.engine.started = func(docker.ContainerSpec) docker.Container { return docker.Container{Status: "exited", ExitCode: 1} }

	err = stack.StartService(t.Context(), queue())

	wantCode(t, err, sandbox.CodeServiceUnhealthy)
	if containers, _ := h.engine.held(); !slices.Equal(containers, []string{cacheName, dbName}) {
		t.Errorf("left %v, want the default services alone", containers)
	}
}
