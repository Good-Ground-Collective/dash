package sandbox_test

import (
	"context"
	"errors"
	"regexp"
	"slices"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

const queueName = network + ".queue"

var regexpDigest = regexp.MustCompile(`@sha256:[0-9a-f]{64}$`)

// kill leaves the container of that name stopped.
func (e *fakeEngine) kill(name string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	for _, held := range e.containers {
		if held.spec.Name == name {
			held.state = docker.Container{Status: "exited", ExitCode: 137}
		}
	}
}

func builtStack(t *testing.T, h *harness, files map[string]string) *sandbox.Stack {
	t.Helper()

	stack, err := h.builder.Build(t.Context(), request(repository(t, files)))
	if err != nil {
		t.Fatalf("Build() failed: %v", err)
	}
	return stack
}

func wantRunning(t *testing.T, stack *sandbox.Stack, name string, want bool) {
	t.Helper()

	running, err := stack.ServiceRunning(t.Context(), name)
	if err != nil || running != want {
		t.Errorf("ServiceRunning(%q) = %v, %v, want %v", name, running, err, want)
	}
}

func TestABuiltStackHoldsTheServicesOfItsStackFile(t *testing.T) {
	h := newHarness()

	stack := builtStack(t, h, map[string]string{".dash/stack.yaml": twoServices})
	write(t, t.TempDir(), ".dash/stack.yaml", "image: other\n")

	var names []string
	for _, service := range stack.Default {
		names = append(names, service.Name)
	}
	if diff := cmp.Diff([]string{"db", "cache"}, names); diff != "" {
		t.Errorf("Default (-want +got):\n%s", diff)
	}
	if len(stack.Optional) != 1 || stack.Optional[0].Name != "queue" {
		t.Errorf("Optional = %v, want the queue", stack.Optional)
	}
}

func TestAddServiceStartsAServiceAsStartServiceDoesAndSaysWhenItRuns(t *testing.T) {
	h := newHarness()
	stack := builtStack(t, h, nil)
	wantRunning(t, stack, "queue", false)

	if err := stack.AddService(t.Context(), queue()); err != nil {
		t.Fatalf("AddService() failed: %v", err)
	}

	wantRunning(t, stack, "queue", true)
	if err := stack.AddService(t.Context(), queue()); !errors.Is(err, sandbox.ErrAlreadyRunning) {
		t.Errorf("AddService() again = %v, want ErrAlreadyRunning", err)
	}
	if err := stack.StartService(t.Context(), queue()); err != nil {
		t.Errorf("StartService() of a running service = %v, want nil", err)
	}
	spec := h.engine.spec(t, queueName)
	if spec.Network != network || spec.Limits.PIDs != 100 || spec.Labels[sandbox.LabelTaskID] != taskID ||
		spec.Labels[sandbox.LabelClaimID] != "claim-1" || !slices.Equal(spec.Aliases, []string{"queue"}) {
		t.Errorf("spec = %+v, want the task's network, caps and labels", spec)
	}
	events := h.log.all()
	recorded, created := slices.Index(events, "record container "+queueName), slices.Index(events, "create container "+queueName)
	if recorded < 0 || created < recorded {
		t.Errorf("events = %v, want the container recorded before it is created", events)
	}
	if err := stack.Remove(t.Context()); err != nil {
		t.Fatalf("Remove() failed: %v", err)
	}
	wantNothingLeft(t, h.engine)
}

func TestAddServiceOfADefaultServiceSaysItRuns(t *testing.T) {
	h := newHarness()
	stack := builtStack(t, h, map[string]string{".dash/stack.yaml": twoServices})

	err := stack.AddService(t.Context(), stack.Default[0])

	if !errors.Is(err, sandbox.ErrAlreadyRunning) {
		t.Errorf("AddService() = %v, want ErrAlreadyRunning", err)
	}
}

func TestAddServiceStartsAgainAServiceWhoseContainerStopped(t *testing.T) {
	h := newHarness()
	stack := builtStack(t, h, nil)
	if err := stack.AddService(t.Context(), queue()); err != nil {
		t.Fatalf("AddService() failed: %v", err)
	}
	h.engine.kill(queueName)
	wantRunning(t, stack, "queue", false)

	if err := stack.AddService(t.Context(), queue()); err != nil {
		t.Fatalf("AddService() of a stopped service failed: %v", err)
	}

	wantRunning(t, stack, "queue", true)
	if created, removed := h.log.count("create container "+queueName), h.log.count("remove container "+queueName); created != 2 || removed != 1 {
		t.Errorf("created %d and removed %d, want the dead one replaced", created, removed)
	}
}

func TestAddServiceThatCannotReplaceAStoppedContainerDoesNotSayItRuns(t *testing.T) {
	h := newHarness()
	stack := builtStack(t, h, nil)
	if err := stack.AddService(t.Context(), queue()); err != nil {
		t.Fatalf("AddService() failed: %v", err)
	}
	h.engine.kill(queueName)
	h.engine.removeErr = errors.New("the engine says no")

	err := stack.AddService(t.Context(), queue())

	if err == nil || errors.Is(err, sandbox.ErrAlreadyRunning) {
		t.Errorf("AddService() = %v, want a failure", err)
	}
	wantRunning(t, stack, "queue", false)
}

func TestAddServiceThatDoesNotBecomeHealthyIsRemoved(t *testing.T) {
	h := newHarness()
	stack := builtStack(t, h, nil)
	h.engine.started = func(docker.ContainerSpec) docker.Container { return docker.Container{Status: "exited", ExitCode: 1} }

	err := stack.AddService(t.Context(), queue())

	if !errors.Is(err, sandbox.ErrNotHealthy) {
		t.Errorf("AddService() = %v, want ErrNotHealthy", err)
	}
	wantRunning(t, stack, "queue", false)
	if containers, _ := h.engine.held(); len(containers) != 0 {
		t.Errorf("left %v, want none", containers)
	}
}

func TestRemoveStopsAServiceBeingAdded(t *testing.T) {
	h := newHarness()
	stack := builtStack(t, h, nil)
	pulling := make(chan struct{})
	h.engine.pulling = func(ctx context.Context, _ string) error {
		close(pulling)
		<-ctx.Done()
		return ctx.Err()
	}
	added := make(chan error, 1)
	go func() { added <- stack.AddService(t.Context(), queue()) }()
	<-pulling

	removed := stack.Remove(t.Context())

	if err := <-added; !errors.Is(err, context.Canceled) || removed != nil {
		t.Errorf("AddService() = %v and Remove() = %v, want the add stopped", err, removed)
	}
	if err := stack.AddService(t.Context(), queue()); !errors.Is(err, sandbox.ErrRemoving) {
		t.Errorf("AddService() after Remove = %v, want ErrRemoving", err)
	}
	wantNothingLeft(t, h.engine)
}

func TestCatalogHoldsPinnedPostgresAndRedis(t *testing.T) {
	catalog := sandbox.Catalog()
	catalog[0].Env["POSTGRES_PASSWORD"] = "changed"

	again := sandbox.Catalog()

	if len(again) != 2 || again[0].Name != "postgres" || again[0].Port != 5432 || again[1].Name != "redis" || again[1].Port != 6379 {
		t.Fatalf("Catalog() = %+v, want postgres and redis", again)
	}
	for _, service := range again {
		if !regexpDigest.MatchString(service.Image) || service.HealthCheck == nil {
			t.Errorf("%s = %+v, want an image pinned by digest and a health check", service.Name, service)
		}
	}
	if again[0].Env["POSTGRES_PASSWORD"] != "dash" {
		t.Errorf("env = %v, want each call to answer its own copy", again[0].Env)
	}
}
