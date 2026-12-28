package sandbox_test

import (
	"context"
	"errors"
	"net"
	"net/http"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// engineStatus is the status the engine answers a GET of path with.
func engineStatus(t *testing.T, socket, path string) int {
	t.Helper()

	client := &http.Client{Transport: &http.Transport{DisableKeepAlives: true, DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", socket)
	}}}
	request, err := http.NewRequestWithContext(t.Context(), http.MethodGet, "http://docker"+path, nil)
	if err != nil {
		t.Fatal(err)
	}
	response, err := client.Do(request)
	if err != nil {
		t.Fatalf("GET %s: %v", path, err)
	}
	defer func() { _ = response.Body.Close() }()
	return response.StatusCode
}

// volumesOf are the names of the volumes the container has mounted.
func volumesOf(t *testing.T, socket, name string) []string {
	t.Helper()

	var said struct {
		Mounts []struct{ Type, Name string }
	}
	askEngine(t, socket, http.MethodGet, "/containers/"+name+"/json", nil, &said)

	var volumes []string
	for _, mount := range said.Mounts {
		if mount.Type == "volume" {
			volumes = append(volumes, mount.Name)
		}
	}
	return volumes
}

// onNetwork runs the program of the service's image in a container on the
// stack's network, and answers its exit code and the volumes it was given.
func onNetwork(ctx context.Context, t *testing.T, engine *markedEngine, socket string, stack *sandbox.Stack, taskID, name string, service standards.StackService, program ...string) (int, []string) {
	t.Helper()

	image, err := engine.InspectImage(ctx, service.Image)
	if err != nil {
		t.Fatalf("InspectImage(%q) failed: %v", service.Image, err)
	}
	created, err := engine.CreateContainer(ctx, docker.ContainerSpec{
		Name: stack.Network + "." + name, Image: image.ID, Entrypoint: program[:1], Command: program[1:],
		Network: stack.Network, Labels: map[string]string{sandbox.LabelBenchDaemon: "1", sandbox.LabelTaskID: taskID},
	})
	if err != nil {
		t.Fatalf("create %s: %v", name, err)
	}
	volumes := volumesOf(t, socket, created.ID)
	if err := engine.StartContainer(ctx, created.ID); err != nil {
		t.Fatalf("start %s: %v", name, err)
	}
	code, err := engine.WaitContainer(ctx, created.ID)
	if err != nil {
		t.Fatalf("wait for %s: %v", name, err)
	}
	return code, volumes
}

func TestCatalogAgainstARealEngine(t *testing.T) {
	engine, socket := realEngine(t)
	ctx, cancel := context.WithTimeout(t.Context(), 8*time.Minute)
	defer cancel()

	log := &journal{}
	builder := &sandbox.Builder{
		Engine:           engine,
		Records:          &fakeRecorder{log: log},
		Caps:             func() (sandbox.Caps, error) { return sandbox.Caps{CPUs: 1, MemoryBytes: 512 << 20, PIDs: 256}, nil },
		Version:          "dev",
		DevelopmentImage: developmentImage,
	}
	taskID := engine.mark + "-catalog"
	network := "dash-task-" + taskID
	stack, err := builder.Build(ctx, sandbox.Request{TaskID: taskID, ClaimID: "claim-1"})
	if err != nil {
		t.Fatalf("Build() failed: %v", err)
	}
	catalog := sandbox.Catalog()
	postgres, redis := catalog[0], catalog[1]

	var volumes []string
	for _, service := range catalog {
		if err := stack.AddService(ctx, service); err != nil {
			t.Fatalf("AddService(%q) failed: %v", service.Name, err)
		}
		if err := stack.AddService(ctx, service); !errors.Is(err, sandbox.ErrAlreadyRunning) {
			t.Errorf("AddService(%q) again = %v, want ErrAlreadyRunning", service.Name, err)
		}
		name := engine.rename(network + "." + service.Name)
		wantHardened(t, socket, name, []string{"CHOWN", "SETGID", "SETUID"}, taskID)
		if log.count("record container "+network+"."+service.Name) != 1 {
			t.Errorf("events = %v, want %s recorded", log.all(), service.Name)
		}
		mounted := volumesOf(t, socket, name)
		if service.Name == postgres.Name && len(mounted) == 0 {
			t.Errorf("%s has no volume, want the one its image declares", service.Name)
		}
		volumes = append(volumes, mounted...)
	}

	reaches := []struct {
		name    string
		service standards.StackService
		want    int
		program []string
	}{
		{"reach-postgres", postgres, 0, []string{"pg_isready", "-h", "postgres", "-U", "postgres"}},
		{"reach-redis", redis, 0, []string{"redis-cli", "-h", "redis", "-e", "ping"}},
		{"redis-error", redis, 1, []string{"redis-cli", "-h", "redis", "-e", "no-such-command"}},
	}
	for _, reach := range reaches {
		code, mounted := onNetwork(ctx, t, engine, socket, stack, taskID, reach.name, reach.service, reach.program...)
		if code != reach.want {
			t.Errorf("%v exited %d, want %d", reach.program, code, reach.want)
		}
		volumes = append(volumes, mounted...)
	}

	killed := engine.rename(network + ".redis")
	if err := engine.KillContainer(ctx, killed); err != nil {
		t.Fatalf("KillContainer(%q) failed: %v", killed, err)
	}
	if _, err := engine.WaitContainer(ctx, killed); err != nil {
		t.Fatalf("WaitContainer(%q) failed: %v", killed, err)
	}
	if running, err := stack.ServiceRunning(ctx, redis.Name); err != nil || running {
		t.Errorf("ServiceRunning() of a killed redis = %v, %v, want false", running, err)
	}
	if err := stack.AddService(ctx, redis); err != nil {
		t.Fatalf("AddService() of a killed redis failed: %v", err)
	}
	if code, mounted := onNetwork(ctx, t, engine, socket, stack, taskID, "reach-again", redis, "redis-cli", "-h", "redis", "-e", "ping"); code != 0 {
		t.Errorf("the restarted redis was not reached: exit %d", code)
	} else {
		volumes = append(volumes, mounted...)
	}
	volumes = append(volumes, volumesOf(t, socket, engine.rename(network+".redis"))...)

	if err := stack.Remove(ctx); err != nil {
		t.Fatalf("Remove() failed: %v", err)
	}

	owned := map[string]string{sandbox.LabelTaskID: taskID}
	containers, err := engine.ListContainers(ctx, owned)
	if err != nil || len(containers) != 0 {
		t.Errorf("ListContainers() = %v, %v, want none", containers, err)
	}
	networks, err := engine.ListNetworks(ctx, owned)
	if err != nil || len(networks) != 0 {
		t.Errorf("ListNetworks() = %v, %v, want none", networks, err)
	}
	for _, volume := range volumes {
		if status := engineStatus(t, socket, "/volumes/"+volume); status != http.StatusNotFound {
			t.Errorf("volume %s answers %d, want it gone", volume, status)
		}
	}
}
