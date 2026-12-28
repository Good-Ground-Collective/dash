package sandbox_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"maps"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	// engineVariable turns the test against a real engine on. Its value starts
	// the name of everything the test makes, and labels it.
	engineVariable = "DASH_TEST_DOCKER"
	testLabel      = "dash.test"

	developmentImage = "node:24-alpine"
	cacheRepository  = "dash-sandbox/"
)

// markedEngine names and labels everything it creates with the test's value, so
// that the test can remove exactly that.
type markedEngine struct {
	*docker.Client
	mark string

	mu      sync.Mutex
	builds  int
	tags    []string
	volumes []string
}

func (e *markedEngine) rename(name string) string { return e.mark + "-" + name }

// image is the name an image the test builds goes by.
func (e *markedEngine) image(ref string) string {
	if strings.HasPrefix(ref, cacheRepository) {
		return e.rename(ref)
	}
	return ref
}

func (e *markedEngine) labelled(labels map[string]string) map[string]string {
	marked := map[string]string{testLabel: e.mark}
	maps.Copy(marked, labels)
	return marked
}

func (e *markedEngine) CreateNetwork(ctx context.Context, spec docker.NetworkSpec) (string, error) {
	spec.Name, spec.Labels = e.rename(spec.Name), e.labelled(spec.Labels)
	return e.Client.CreateNetwork(ctx, spec)
}

func (e *markedEngine) CreateContainer(ctx context.Context, spec docker.ContainerSpec) (docker.Created, error) {
	spec.Name, spec.Labels = e.rename(spec.Name), e.labelled(spec.Labels)
	if spec.Network != "" && spec.Network != "none" {
		spec.Network = e.rename(spec.Network)
	}
	spec.Mounts = slices.Clone(spec.Mounts)
	for i, mount := range spec.Mounts {
		if mount.Type == docker.VolumeMount {
			spec.Mounts[i].Source = e.rename(mount.Source)
		}
	}
	return e.Client.CreateContainer(ctx, spec)
}

func (e *markedEngine) NetworkSubnets(ctx context.Context, network string) ([]docker.Subnet, error) {
	return e.Client.NetworkSubnets(ctx, e.rename(network))
}

func (e *markedEngine) CreateVolume(ctx context.Context, spec docker.VolumeSpec) error {
	spec.Name, spec.Labels = e.rename(spec.Name), e.labelled(spec.Labels)
	e.mu.Lock()
	if !slices.Contains(e.volumes, spec.Name) {
		e.volumes = append(e.volumes, spec.Name)
	}
	e.mu.Unlock()
	return e.Client.CreateVolume(ctx, spec)
}

func (e *markedEngine) InspectImage(ctx context.Context, ref string) (docker.Image, error) {
	return e.Client.InspectImage(ctx, e.image(ref))
}

func (e *markedEngine) RemoveImage(ctx context.Context, ref string) error {
	return e.Client.RemoveImage(ctx, e.image(ref))
}

func (e *markedEngine) BuildImage(ctx context.Context, options docker.BuildOptions) (string, error) {
	e.mu.Lock()
	e.builds++
	for i, tag := range options.Tags {
		options.Tags[i] = e.image(tag)
		e.tags = append(e.tags, options.Tags[i])
	}
	e.mu.Unlock()
	options.Labels = e.labelled(options.Labels)
	return e.Client.BuildImage(ctx, options)
}

// sweep removes what carries the test's label, and nothing else.
func (e *markedEngine) sweep(t *testing.T) {
	t.Helper()

	ctx := context.Background()
	mine := map[string]string{testLabel: e.mark}
	containers, err := e.ListContainers(ctx, mine)
	if err != nil {
		t.Errorf("list the test's containers: %v", err)
	}
	for _, container := range containers {
		if err := e.Client.RemoveContainer(ctx, container.ID); err != nil && !errors.Is(err, docker.ErrNotFound) {
			t.Errorf("remove %v: %v", container.Names, err)
		}
	}
	networks, err := e.ListNetworks(ctx, mine)
	if err != nil {
		t.Errorf("list the test's networks: %v", err)
	}
	for _, network := range networks {
		if err := e.RemoveNetwork(ctx, network.ID); err != nil && !errors.Is(err, docker.ErrNotFound) {
			t.Errorf("remove %s: %v", network.Name, err)
		}
	}
	for _, volume := range e.volumes {
		if err := e.Client.RemoveVolume(ctx, volume); err != nil && !errors.Is(err, docker.ErrNotFound) {
			t.Errorf("remove %s: %v", volume, err)
		}
	}
	for _, tag := range e.tags {
		image, err := e.Client.InspectImage(ctx, tag)
		if errors.Is(err, docker.ErrNotFound) {
			continue
		}
		if err != nil || image.Labels[testLabel] != e.mark {
			t.Errorf("image %s is not the test's to remove: %v", tag, err)
			continue
		}
		if err := e.Client.RemoveImage(ctx, tag); err != nil {
			t.Errorf("remove %s: %v", tag, err)
		}
	}
}

// engineSocket is the first engine socket there is.
func engineSocket() string {
	home, _ := os.UserHomeDir()
	for _, path := range []string{
		strings.TrimPrefix(os.Getenv("DOCKER_HOST"), "unix://"),
		docker.SystemSocket,
		filepath.Join(home, ".orbstack", "run", "docker.sock"),
		filepath.Join(home, ".docker", "run", "docker.sock"),
	} {
		if _, err := os.Stat(path); path != "" && err == nil {
			return path
		}
	}
	return ""
}

type reportedContainer struct {
	Config     struct{ Labels map[string]string }
	HostConfig struct {
		NanoCPUs      int64 `json:"NanoCpus"`
		Memory        int64
		MemorySwap    int64
		PidsLimit     int64
		CapAdd        []string
		CapDrop       []string
		SecurityOpt   []string
		Init          bool
		RestartPolicy struct{ Name string }
	}
}

// askEngine makes a call the Docker client has no method for, and reads the
// answer into out.
func askEngine(t *testing.T, socket, method, path string, document, out any) {
	t.Helper()

	client := &http.Client{Transport: &http.Transport{DisableKeepAlives: true, DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", socket)
	}}}
	body, err := json.Marshal(document)
	if err != nil {
		t.Fatal(err)
	}
	request, err := http.NewRequestWithContext(t.Context(), method, "http://docker"+path, bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := client.Do(request)
	if err != nil {
		t.Fatalf("%s %s: %v", method, path, err)
	}
	defer func() { _ = response.Body.Close() }()
	if err := json.NewDecoder(response.Body).Decode(out); err != nil || response.StatusCode/100 != 2 {
		t.Fatalf("%s %s: status %d, %v", method, path, response.StatusCode, err)
	}
}

// reported asks the engine itself how a container was set up.
func reported(t *testing.T, socket, name string) reportedContainer {
	t.Helper()

	var said reportedContainer
	askEngine(t, socket, http.MethodGet, "/containers/"+name+"/json", nil, &said)
	return said
}

// realEngine is the engine on this machine and its socket, holding the
// development image. The test is skipped when it was not asked for or no engine
// answers, and what it makes is removed when it ends.
func realEngine(t *testing.T) (*markedEngine, string) {
	t.Helper()

	mark := os.Getenv(engineVariable)
	if mark == "" {
		t.Skip(engineVariable + " is not set")
	}
	socket := engineSocket()
	client := docker.New(docker.Sockets{System: socket})
	if socket == "" || client.Ping(t.Context()) != nil {
		t.Skip("no container engine answers")
	}
	engine := &markedEngine{Client: client, mark: mark}
	t.Cleanup(func() { engine.sweep(t) })
	if _, err := client.InspectImage(t.Context(), developmentImage); errors.Is(err, docker.ErrNotFound) {
		if err := client.PullImage(t.Context(), developmentImage, nil); err != nil {
			t.Fatalf("pull %s: %v", developmentImage, err)
		}
	}
	return engine, socket
}

func TestStackAgainstARealEngine(t *testing.T) {
	engine, socket := realEngine(t)
	mark := engine.mark
	ctx, cancel := context.WithTimeout(t.Context(), 8*time.Minute)
	defer cancel()

	dir := repository(t, map[string]string{
		standards.StackFilePath: `dockerfile: Dockerfile
services:
  default:
    - name: db
      image: postgres:18-alpine
      port: 5432
      env: {POSTGRES_PASSWORD: fake-integration-password}
      healthCheck: {command: [pg_isready, -U, postgres, -h, 127.0.0.1], intervalSeconds: 1}
    - name: cache
      image: redis:8-alpine
      port: 6379
`,
		"Dockerfile":    "# syntax=docker/dockerfile:1\nFROM ghcr.io/good-ground-collective/dash-bench-sandbox:anything\nCOPY . /workspace\n",
		".dockerignore": "ignored\n",
		"ignored":       "x",
		"hello":         mark,
	})
	log := &journal{}
	builder := &sandbox.Builder{
		Engine:           engine,
		Records:          &fakeRecorder{log: log},
		Caps:             func() (sandbox.Caps, error) { return sandbox.Caps{CPUs: 1, MemoryBytes: 512 << 20, PIDs: 256}, nil },
		Version:          "dev",
		DevelopmentImage: developmentImage,
	}
	asked := sandbox.Request{TaskID: mark + "-task", ClaimID: "claim-1", Repository: "dash-test/stack", Dir: dir}
	network := "dash-task-" + asked.TaskID

	stack, err := builder.Build(ctx, asked)
	if err != nil {
		t.Fatalf("Build() failed: %v", err)
	}

	reachBoth(ctx, t, engine, stack, asked.TaskID)
	wantHardened(t, socket, engine.rename(network+".db"), []string{"CHOWN", "SETGID", "SETUID"}, asked.TaskID)
	wantHardened(t, socket, engine.rename(network+".cache"), []string{"CHOWN", "SETGID", "SETUID"}, asked.TaskID)

	if err := stack.Remove(ctx); err != nil {
		t.Fatalf("Remove() failed: %v", err)
	}
	again, err := builder.Build(ctx, asked)
	if err != nil {
		t.Fatalf("Build() again failed: %v", err)
	}
	if engine.builds != 1 || again.Image != stack.Image {
		t.Errorf("built %d times, images %s and %s, want the first reused", engine.builds, stack.Image, again.Image)
	}

	for range 2 {
		if err := again.Remove(ctx); err != nil {
			t.Fatalf("Remove() failed: %v", err)
		}
	}
	owned := map[string]string{sandbox.LabelTaskID: asked.TaskID}
	containers, err := engine.ListContainers(ctx, owned)
	if err != nil || len(containers) != 0 {
		t.Errorf("ListContainers() = %v, %v, want none", containers, err)
	}
	networks, err := engine.ListNetworks(ctx, owned)
	if err != nil || len(networks) != 0 {
		t.Errorf("ListNetworks() = %v, %v, want none", networks, err)
	}
}

// reachBoth runs a container of the stack's image on its network, which
// connects to each service by name and reads what the build copied.
func reachBoth(ctx context.Context, t *testing.T, engine *markedEngine, stack *sandbox.Stack, taskID string) {
	t.Helper()

	script := `const fs = require('node:fs'), net = require('node:net');
if (fs.readFileSync('/workspace/hello', 'utf8') !== process.argv[1] || fs.existsSync('/workspace/ignored')) process.exit(2);
for (const [host, port] of [['db', 5432], ['cache', 6379]]) {
  const socket = net.connect({ host, port }, () => socket.end());
  socket.on('error', () => process.exit(3));
}`
	created, err := engine.CreateContainer(ctx, docker.ContainerSpec{
		Name: stack.Network + ".agent", Image: stack.Image, Entrypoint: []string{"node"}, Command: []string{"-e", script, engine.mark},
		Network: stack.Network, Labels: map[string]string{sandbox.LabelBenchDaemon: "1", sandbox.LabelTaskID: taskID},
	})
	if err != nil {
		t.Fatalf("create the agent's container: %v", err)
	}
	if err := engine.StartContainer(ctx, created.ID); err != nil {
		t.Fatalf("start the agent's container: %v", err)
	}
	code, err := engine.WaitContainer(ctx, created.ID)
	if err != nil || code != 0 {
		t.Errorf("the agent's container exited %d, %v, want it to reach db and cache by name", code, err)
	}
}

func wantHardened(t *testing.T, socket, name string, kept []string, taskID string) {
	t.Helper()

	got := reported(t, socket, name)
	host := got.HostConfig
	for i, capability := range host.CapAdd {
		host.CapAdd[i] = strings.TrimPrefix(capability, "CAP_")
	}
	slices.Sort(host.CapAdd)
	if host.NanoCPUs != 1e9 || host.Memory != 512<<20 || host.MemorySwap != 512<<20 || host.PidsLimit != 256 || host.RestartPolicy.Name != "no" {
		t.Errorf("%s limits = %+v, want 1 CPU, 512 MiB, 256 processes and no restart", name, host)
	}
	if diff := cmp.Diff(kept, host.CapAdd); diff != "" || !slices.Equal(host.CapDrop, []string{"ALL"}) || !host.Init ||
		!slices.Contains(host.SecurityOpt, "no-new-privileges") {
		t.Errorf("%s hardening = %+v (-want +got):\n%s", name, host, diff)
	}
	labels := got.Config.Labels
	if labels[sandbox.LabelBenchDaemon] != "1" || labels[sandbox.LabelTaskID] != taskID || labels[sandbox.LabelClaimID] != "claim-1" {
		t.Errorf("%s labels = %v, want the task's", name, labels)
	}
}
