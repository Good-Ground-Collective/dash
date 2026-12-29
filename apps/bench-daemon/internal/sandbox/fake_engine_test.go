package sandbox_test

import (
	"archive/tar"
	"context"
	"errors"
	"fmt"
	"io"
	"maps"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

// journal is the order in which things were recorded, created and removed.
type journal struct {
	mu     sync.Mutex
	events []string
}

func (j *journal) add(format string, args ...any) {
	j.mu.Lock()
	defer j.mu.Unlock()
	j.events = append(j.events, fmt.Sprintf(format, args...))
}

func (j *journal) all() []string {
	j.mu.Lock()
	defer j.mu.Unlock()
	return slices.Clone(j.events)
}

func (j *journal) count(prefix string) int {
	count := 0
	for _, event := range j.all() {
		if strings.HasPrefix(event, prefix) {
			count++
		}
	}
	return count
}

// after is what follows prefix in the first event that starts with it.
func (j *journal) after(prefix string) string {
	for _, event := range j.all() {
		if rest, found := strings.CutPrefix(event, prefix); found {
			return rest
		}
	}
	return ""
}

type fakeRecorder struct {
	log       *journal
	recordErr error
}

func (r *fakeRecorder) RecordNetwork(_, network string) error {
	r.log.add("record network %s", network)
	return r.recordErr
}

func (r *fakeRecorder) RecordContainer(_, container string) error {
	r.log.add("record container %s", container)
	return r.recordErr
}

func (r *fakeRecorder) RecordImage(_, image string) error {
	r.log.add("record image %s", image)
	return r.recordErr
}

func (r *fakeRecorder) RecordRunImage(_, id string) error {
	r.log.add("record run image %s", id)
	return r.recordErr
}

func (r *fakeRecorder) ForgetStack(taskID string) error {
	r.log.add("forget %s", taskID)
	return nil
}

type fakeContainer struct {
	spec  docker.ContainerSpec
	state docker.Container
}

type fakeBuild struct {
	options docker.BuildOptions
	files   map[string]string
	headers map[string]*tar.Header
}

// fakeEngine is an engine held in memory. Its hooks are set before it is used.
type fakeEngine struct {
	docker.Engine

	log *journal

	mu         sync.Mutex
	images     map[string]docker.Image
	containers map[string]*fakeContainer
	networks   map[string]docker.Network
	builds     []fakeBuild
	specs      []docker.ContainerSpec
	next       int

	cpus      int
	arch      string
	pullErrs  map[string]error
	onBuild   map[string][]string
	warnings  []string
	createErr error
	removeErr error
	volumeErr error
	conflicts int
	unlabel   bool

	pulling  func(ctx context.Context, ref string) error
	building func(ctx context.Context) error
	creating func(ctx context.Context, name string)
	// output answers what an attached container prints, or why it fails.
	output    func(spec docker.ContainerSpec) (string, error)
	exitCode  int
	subnetErr error
	startErr  func(name string) error

	// started answers the state a container is in once started.
	started func(spec docker.ContainerSpec) docker.Container
}

func newFakeEngine(log *journal) *fakeEngine {
	return &fakeEngine{
		log: log, cpus: 8, arch: "arm64",
		images:     map[string]docker.Image{},
		containers: map[string]*fakeContainer{},
		networks:   map[string]docker.Network{},
		pullErrs:   map[string]error{},
		onBuild:    map[string][]string{},
		started:    healthyState,
	}
}

func isProbe(spec docker.ContainerSpec) bool { return strings.Contains(spec.Name, ".probe.") }

func healthyState(spec docker.ContainerSpec) docker.Container {
	if isProbe(spec) {
		return docker.Container{Status: "exited"}
	}
	state := docker.Container{Status: "running", Running: true}
	if spec.Health != nil {
		state.Health = "healthy"
	}
	return state
}

func (e *fakeEngine) Info(context.Context) (docker.Info, error) {
	return docker.Info{CPUs: e.cpus}, nil
}

func (e *fakeEngine) Version(context.Context) (docker.Version, error) {
	return docker.Version{OS: "linux", Arch: e.arch}, nil
}

func (e *fakeEngine) hold(ref string, labels map[string]string) docker.Image {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.next++
	image := docker.Image{ID: fmt.Sprintf("sha256:%064d", e.next), Labels: labels, OnBuild: e.onBuild[ref]}
	e.images[ref] = image
	return image
}

func (e *fakeEngine) InspectImage(_ context.Context, ref string) (docker.Image, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if image, ok := e.images[ref]; ok {
		return image, nil
	}
	for _, image := range e.images {
		if image.ID == ref {
			return image, nil
		}
	}
	return docker.Image{}, docker.ErrNotFound
}

func (e *fakeEngine) PullImage(ctx context.Context, ref string, _ func(docker.Progress)) error {
	e.log.add("pull %s", ref)
	if e.pulling != nil {
		if err := e.pulling(ctx, ref); err != nil {
			return err
		}
	}
	if err := e.pullErrs[ref]; err != nil {
		return err
	}
	e.hold(ref, nil)
	return nil
}

func (e *fakeEngine) RemoveImage(_ context.Context, ref string) error {
	e.log.add("remove image %s", ref)
	e.mu.Lock()
	defer e.mu.Unlock()
	delete(e.images, ref)
	return nil
}

func (e *fakeEngine) BuildImage(ctx context.Context, options docker.BuildOptions) (string, error) {
	e.log.add("build %s", options.Tags[0])
	if e.building != nil {
		if err := e.building(ctx); err != nil {
			return "", err
		}
	}
	build := fakeBuild{options: options, files: map[string]string{}, headers: map[string]*tar.Header{}}
	archive := tar.NewReader(options.Context)
	for {
		header, err := archive.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return "", &docker.Error{Op: "build image", Message: "the build context could not be read"}
		}
		content, err := io.ReadAll(archive)
		if err != nil {
			return "", &docker.Error{Op: "build image", Message: "the build context could not be read"}
		}
		build.files[header.Name], build.headers[header.Name] = string(content), header
	}
	labels := options.Labels
	if e.unlabel {
		labels = nil
	}
	image := e.hold(options.Tags[0], labels)
	e.mu.Lock()
	defer e.mu.Unlock()
	e.builds = append(e.builds, build)
	return image.ID, nil
}

func (e *fakeEngine) built() []fakeBuild {
	e.mu.Lock()
	defer e.mu.Unlock()
	return slices.Clone(e.builds)
}

func (e *fakeEngine) CreateNetwork(ctx context.Context, spec docker.NetworkSpec) (string, error) {
	if e.creating != nil {
		e.creating(ctx, spec.Name)
	}
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	e.log.add("create network %s", spec.Name)
	e.mu.Lock()
	defer e.mu.Unlock()
	e.next++
	id := fmt.Sprintf("net%d", e.next)
	e.networks[id] = docker.Network{ID: id, Name: spec.Name, Labels: spec.Labels}
	return id, nil
}

func carries(labels, wanted map[string]string) bool {
	for key, value := range wanted {
		if labels[key] != value {
			return false
		}
	}
	return len(wanted) > 0
}

func (e *fakeEngine) ListNetworks(_ context.Context, labels map[string]string) ([]docker.Network, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	var found []docker.Network
	for _, network := range e.networks {
		if carries(network.Labels, labels) {
			found = append(found, network)
		}
	}
	return found, nil
}

func (e *fakeEngine) RemoveNetwork(_ context.Context, network string) error {
	e.mu.Lock()
	defer e.mu.Unlock()
	held, ok := e.networks[network]
	if !ok {
		return docker.ErrNotFound
	}
	delete(e.networks, network)
	e.log.add("remove network %s", held.Name)
	return nil
}

func (e *fakeEngine) CreateContainer(ctx context.Context, spec docker.ContainerSpec) (docker.Created, error) {
	if e.creating != nil {
		e.creating(ctx, spec.Name)
	}
	if ctx.Err() != nil {
		return docker.Created{}, ctx.Err()
	}
	e.log.add("create container %s", spec.Name)
	if e.createErr != nil {
		return docker.Created{}, e.createErr
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	e.next++
	id := fmt.Sprintf("c%04d", e.next)
	e.containers[id] = &fakeContainer{spec: spec, state: docker.Container{ID: id, Status: "created"}}
	e.specs = append(e.specs, spec)
	return docker.Created{ID: id, Warnings: e.warnings}, nil
}

func (e *fakeEngine) StartContainer(_ context.Context, id string) error {
	e.mu.Lock()
	defer e.mu.Unlock()
	held := e.containers[id]
	if e.startErr != nil {
		if err := e.startErr(held.spec.Name); err != nil {
			return err
		}
	}
	held.state = e.started(held.spec)
	e.log.add("start %s", held.spec.Name)
	return nil
}

func (e *fakeEngine) InspectContainer(_ context.Context, id string) (docker.Container, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	held, ok := e.containers[id]
	if !ok {
		return docker.Container{}, docker.ErrNotFound
	}
	return held.state, nil
}

func (e *fakeEngine) ListContainers(_ context.Context, labels map[string]string) ([]docker.ContainerSummary, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	var found []docker.ContainerSummary
	for _, id := range slices.Sorted(maps.Keys(e.containers)) {
		if held := e.containers[id]; carries(held.spec.Labels, labels) {
			found = append(found, docker.ContainerSummary{ID: id, Names: []string{held.spec.Name}, Labels: held.spec.Labels})
		}
	}
	return found, nil
}

func (e *fakeEngine) RemoveContainer(_ context.Context, id string) error {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.removeErr != nil {
		return e.removeErr
	}
	held, ok := e.containers[id]
	if !ok {
		return docker.ErrNotFound
	}
	if e.conflicts > 0 {
		e.conflicts--
		return docker.ErrConflict
	}
	delete(e.containers, id)
	e.log.add("remove container %s", held.spec.Name)
	return nil
}

func (e *fakeEngine) held() (containers, networks []string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	for _, container := range e.containers {
		containers = append(containers, container.spec.Name)
	}
	for _, network := range e.networks {
		networks = append(networks, network.Name)
	}
	slices.Sort(containers)
	slices.Sort(networks)
	return containers, networks
}

func (e *fakeEngine) spec(t *testing.T, name string) docker.ContainerSpec {
	t.Helper()

	e.mu.Lock()
	defer e.mu.Unlock()
	for _, spec := range e.specs {
		if spec.Name == name {
			return spec
		}
	}
	t.Fatalf("no container %s was created", name)
	return docker.ContainerSpec{}
}

// id is the ID of the container last created under name.
func (e *fakeEngine) id(name string) string {
	e.mu.Lock()
	defer e.mu.Unlock()
	var found string
	for _, id := range slices.Sorted(maps.Keys(e.containers)) {
		if e.containers[id].spec.Name == name {
			found = id
		}
	}
	return found
}

func (e *fakeEngine) NetworkSubnets(context.Context, string) ([]docker.Subnet, error) {
	return []docker.Subnet{{Subnet: "192.168.97.0/24", Gateway: "192.168.97.1"}}, e.subnetErr
}

func (e *fakeEngine) CreateVolume(_ context.Context, spec docker.VolumeSpec) error {
	e.log.add("create volume %s", spec.Name)
	return e.volumeErr
}

func (e *fakeEngine) AttachContainer(_ context.Context, id string) (docker.Stream, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	return &printed{engine: e, spec: e.containers[id].spec}, nil
}

func (e *fakeEngine) WaitContainer(context.Context, string) (int, error) { return e.exitCode, nil }

// printed is an attached container that prints what the engine's output says.
type printed struct {
	docker.Stream

	engine *fakeEngine
	spec   docker.ContainerSpec
}

func (p *printed) CopyOutput(stdout, _ io.Writer) error {
	text, err := p.engine.output(p.spec)
	if err != nil {
		return err
	}
	_, err = io.WriteString(stdout, text)
	return err
}

func (p *printed) Close() error { return nil }

// wantNothingLeft fails the test when a container or network is still there.
func wantNothingLeft(t *testing.T, engine *fakeEngine) {
	t.Helper()

	containers, networks := engine.held()
	if len(containers) > 0 || len(networks) > 0 {
		t.Errorf("left containers %v and networks %v, want none", containers, networks)
	}
}

var _ sandbox.Recorder = (*fakeRecorder)(nil)
