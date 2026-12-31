package tasks_test

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

const boxBaseImage = "sha256:" + "ab" + "cdabcdabcdabcdabcdabcdabcdabcdabcdabcdabcdabcdabcdabcdabcdabcd"

var errBroken = errors.New("broken")

// boxScript is the runner a fake container runs: it reads the lines the daemon
// writes and writes its own, and answers its exit code once it returns. It
// stops when its input or output is closed.
type boxScript func(in *bufio.Scanner, out io.Writer) int

// boxEngine is an engine whose runner containers run a boxScript.
type boxEngine struct {
	docker.Engine

	script boxScript
	// fails says whether the step, on the container or thing of that name,
	// fails.
	fails func(step, name string) bool
	// pulling, when set, is how a pull goes, and its nil error the image's
	// arrival.
	pulling func(ctx context.Context) error

	mu         sync.Mutex
	events     []string
	containers map[string]*boxContainer
	networks   map[string]map[string]string
	specs      []docker.ContainerSpec
	hasImage   bool
	version    string
	next       int
}

type boxContainer struct {
	spec    docker.ContainerSpec
	running bool
	table   string

	input    *io.PipeReader
	written  *io.PipeWriter
	output   *io.PipeReader
	printed  *io.PipeWriter
	exited   chan struct{}
	code     int
	stopping sync.Once
}

func (c *boxContainer) stop(code int) {
	c.stopping.Do(func() {
		c.code = code
		_ = c.input.Close()
		_ = c.printed.Close()
		close(c.exited)
	})
}

func newBoxEngine(t *testing.T, script boxScript) *boxEngine {
	t.Helper()

	e := &boxEngine{script: script, containers: map[string]*boxContainer{}, networks: map[string]map[string]string{}, hasImage: true}
	t.Cleanup(func() {
		e.mu.Lock()
		defer e.mu.Unlock()
		for _, held := range e.containers {
			held.stop(137)
		}
	})
	return e
}

// step notes an event and answers the failure set for it.
func (e *boxEngine) step(step, name string) error {
	e.mu.Lock()
	e.events = append(e.events, step+" "+name)
	fails := e.fails
	e.mu.Unlock()
	if fails != nil && fails(step, name) {
		return &docker.Error{Op: step, Message: "broken"}
	}
	return nil
}

func (e *boxEngine) happened() []string {
	e.mu.Lock()
	defer e.mu.Unlock()
	return slices.Clone(e.events)
}

// left are the containers and networks the engine holds.
func (e *boxEngine) left() []string {
	e.mu.Lock()
	defer e.mu.Unlock()
	var left []string
	for _, held := range e.containers {
		left = append(left, held.spec.Name)
	}
	return slices.Sorted(slices.Values(append(left, slices.Collect(maps.Keys(e.networks))...)))
}

// created are the specs of every container asked for, in order.
func (e *boxEngine) created() []docker.ContainerSpec {
	e.mu.Lock()
	defer e.mu.Unlock()
	return slices.Clone(e.specs)
}

// runner is the spec of the runner's container.
func (e *boxEngine) runner(t *testing.T) docker.ContainerSpec {
	t.Helper()

	for _, spec := range e.created() {
		if strings.HasSuffix(spec.Name, ".task.runner") {
			return spec
		}
	}
	t.Fatalf("no runner container was created: %v", e.happened())
	return docker.ContainerSpec{}
}

func (e *boxEngine) Info(context.Context) (docker.Info, error) {
	return docker.Info{CPUs: 8}, nil
}

func (e *boxEngine) InspectImage(context.Context, string) (docker.Image, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if !e.hasImage {
		return docker.Image{}, docker.ErrNotFound
	}
	return docker.Image{ID: boxBaseImage}, nil
}

// loseImage removes the base image, and version is that of the engine without
// it.
func (e *boxEngine) loseImage(version string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.hasImage, e.version = false, version
}

func (e *boxEngine) Ping(context.Context) error { return nil }

func (e *boxEngine) Version(context.Context) (docker.Version, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	return docker.Version{Engine: e.version, APIVersion: "1.54", Components: []string{"Engine"}}, nil
}

func (e *boxEngine) PullImage(ctx context.Context, ref string, _ func(docker.Progress)) error {
	if err := e.step("pull", ref); err != nil {
		return err
	}
	if e.pulling != nil {
		if err := e.pulling(ctx); err != nil {
			return err
		}
		e.publish()
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if !e.hasImage {
		return &docker.Error{Op: "pull image", Message: "no such tag", Status: 404}
	}
	return nil
}

func (e *boxEngine) publish() {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.hasImage = true
}

func (e *boxEngine) CreateNetwork(_ context.Context, spec docker.NetworkSpec) (string, error) {
	if err := e.step("create network", spec.Name); err != nil {
		return "", err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	e.networks[spec.Name] = spec.Labels
	return spec.Name, nil
}

func (e *boxEngine) NetworkSubnets(context.Context, string) ([]docker.Subnet, error) {
	return []docker.Subnet{{Subnet: "192.168.97.0/24", Gateway: "192.168.97.1"}}, nil
}

func (e *boxEngine) ListNetworks(_ context.Context, labels map[string]string) ([]docker.Network, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	var found []docker.Network
	for name, has := range e.networks {
		if labelled(has, labels) {
			found = append(found, docker.Network{ID: name, Name: name, Labels: has})
		}
	}
	return found, nil
}

func (e *boxEngine) RemoveNetwork(_ context.Context, network string) error {
	if err := e.step("remove network", network); err != nil {
		return err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	delete(e.networks, network)
	return nil
}

func (e *boxEngine) CreateVolume(_ context.Context, spec docker.VolumeSpec) error {
	return e.step("create volume", spec.Name)
}

func (e *boxEngine) CreateContainer(_ context.Context, spec docker.ContainerSpec) (docker.Created, error) {
	if err := e.step("create", spec.Name); err != nil {
		return docker.Created{}, err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	e.next++
	id := fmt.Sprintf("%064x", e.next)
	held := &boxContainer{spec: spec, exited: make(chan struct{})}
	held.input, held.written = io.Pipe()
	held.output, held.printed = io.Pipe()
	e.containers[id] = held
	e.specs = append(e.specs, spec)
	return docker.Created{ID: id}, nil
}

func (e *boxEngine) held(id string) *boxContainer {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.containers[id]
}

func (e *boxEngine) StartContainer(_ context.Context, id string) error {
	held := e.held(id)
	if err := e.step("start", held.spec.Name); err != nil {
		return err
	}
	e.mu.Lock()
	held.running = true
	e.mu.Unlock()
	if strings.HasSuffix(held.spec.Name, ".task.runner") {
		go func() { held.stop(e.script(bufio.NewScanner(held.input), held.printed)) }()
	}
	return nil
}

func (e *boxEngine) AttachContainer(_ context.Context, id string) (docker.Stream, error) {
	held := e.held(id)
	if err := e.step("attach", held.spec.Name); err != nil {
		return nil, err
	}
	return &boxStream{engine: e, container: held}, nil
}

func (e *boxEngine) WaitContainer(ctx context.Context, id string) (int, error) {
	held := e.held(id)
	if held == nil {
		return 0, docker.ErrNotFound
	}
	// A helper of the network block has nothing to run.
	if !strings.HasSuffix(held.spec.Name, ".task.runner") {
		return 0, nil
	}
	select {
	case <-held.exited:
		return held.code, nil
	case <-ctx.Done():
		return 0, ctx.Err()
	}
}

func (e *boxEngine) KillContainer(_ context.Context, id string) error {
	held := e.held(id)
	if held == nil {
		return docker.ErrNotFound
	}
	if err := e.step("kill", held.spec.Name); err != nil {
		return err
	}
	held.stop(137)
	return nil
}

func (e *boxEngine) InspectContainer(_ context.Context, id string) (docker.Container, error) {
	held := e.held(id)
	if held == nil {
		return docker.Container{}, docker.ErrNotFound
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	return docker.Container{ID: id, Running: held.running, Status: "running"}, nil
}

func (e *boxEngine) RemoveContainer(_ context.Context, id string) error {
	held := e.held(id)
	if held == nil {
		return docker.ErrNotFound
	}
	if err := e.step("remove", held.spec.Name); err != nil {
		return err
	}
	held.stop(137)
	e.mu.Lock()
	defer e.mu.Unlock()
	delete(e.containers, id)
	return nil
}

func (e *boxEngine) ListContainers(_ context.Context, labels map[string]string) ([]docker.ContainerSummary, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	var found []docker.ContainerSummary
	for id, held := range e.containers {
		if labelled(held.spec.Labels, labels) {
			found = append(found, docker.ContainerSummary{ID: id, Names: []string{held.spec.Name}, Labels: held.spec.Labels})
		}
	}
	return found, nil
}

func labelled(has, wanted map[string]string) bool {
	for name, value := range wanted {
		if has[name] != value {
			return false
		}
	}
	return true
}

// boxStream is the attachment to one fake container. A helper of the network
// block prints what its command asks for.
type boxStream struct {
	docker.Stream

	engine    *boxEngine
	container *boxContainer
}

func (s *boxStream) Write(p []byte) (int, error) { return s.container.written.Write(p) }

func (s *boxStream) CopyOutput(stdout, _ io.Writer) error {
	spec := s.container.spec
	if strings.HasSuffix(spec.Name, ".task.runner") {
		_, err := io.Copy(stdout, s.container.output)
		return err
	}
	said := ""
	switch command := spec.Entrypoint[0]; {
	case isFolderTest(spec.Name):
		said = readBack(spec)
	case command == "cat":
		said = "nameserver 127.0.0.11\n"
	case command == "sh":
		s.engine.setTable(spec.Namespace, spec.Command[len(spec.Command)-1])
	case command == "nft":
		said = s.engine.table(spec.Namespace)
	}
	if err := s.engine.step("run "+spec.Entrypoint[0], spec.Name); err != nil {
		return err
	}
	_, err := io.WriteString(stdout, said)
	return err
}

func isFolderTest(name string) bool { return strings.HasPrefix(name, "dash-mount-test.") }

// readBack does what the container that tests the shared folders does.
func readBack(spec docker.ContainerSpec) string {
	var said strings.Builder
	for i, mount := range spec.Mounts {
		value, _ := os.ReadFile(filepath.Join(mount.Source, "sent"))
		said.Write(value)
		if answer := spec.Command[2+2*i+1]; answer != "" {
			_ = os.WriteFile(filepath.Join(mount.Source, path.Base(answer)), value, 0o600)
		}
	}
	return said.String()
}

func (s *boxStream) Close() error {
	_ = s.container.written.Close()
	_ = s.container.output.Close()
	return nil
}

func (e *boxEngine) setTable(namespace, table string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if held := e.containers[namespace]; held != nil {
		held.table = table
	}
}

func (e *boxEngine) table(namespace string) string {
	e.mu.Lock()
	defer e.mu.Unlock()
	if held := e.containers[namespace]; held != nil {
		return held.table
	}
	return ""
}

// boxSay writes one line of the runner.
func boxSay(out io.Writer, line map[string]any) {
	encoded, err := json.Marshal(line)
	if err != nil {
		panic(err)
	}
	_, _ = fmt.Fprintf(out, "%s\n", encoded)
}
