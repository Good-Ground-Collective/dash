package sandbox_test

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const fromBase = "FROM ghcr.io/good-ground-collective/dash-bench-sandbox:any\n"

func dockerfileRepository(t *testing.T, dockerfile string) string {
	t.Helper()
	return repository(t, map[string]string{standards.StackFilePath: "dockerfile: Dockerfile\n", "Dockerfile": dockerfile})
}

var cacheTag = regexp.MustCompile(`^dash-sandbox/owner-name-[a-f0-9]{16}:[a-f0-9]{64}$`)

func TestADockerfileIsBuiltOnceAndItsTagReused(t *testing.T) {
	h := newHarness()
	dir := dockerfileRepository(t, fromBase+"RUN true\n")

	first, err := h.builder.Build(t.Context(), request(dir))
	if err != nil {
		t.Fatalf("Build() failed: %v", err)
	}
	second := request(dir)
	second.TaskID = "task-2"
	again, err := h.builder.Build(t.Context(), second)
	if err != nil {
		t.Fatalf("Build() again failed: %v", err)
	}

	builds := h.engine.built()
	if len(builds) != 1 || first.Image != again.Image {
		t.Fatalf("built %d times, images %s and %s, want one build", len(builds), first.Image, again.Image)
	}
	options := builds[0].options
	tag := options.Tags[0]
	if !cacheTag.MatchString(tag) || options.PullBase {
		t.Errorf("tag %q with PullBase %v, want %s without it", tag, options.PullBase, cacheTag)
	}
	wantLabels := map[string]string{
		"dash.bench-daemon": "1", "dash.task-id": taskID, "dash.claim-id": "claim-1",
		"dash.repository": "owner/name", "dash.dockerfile": tag[strings.LastIndex(tag, ":")+1:],
	}
	if diff := cmp.Diff(wantLabels, options.Labels); diff != "" {
		t.Errorf("labels (-want +got):\n%s", diff)
	}
	slug := strings.TrimPrefix(tag[:strings.LastIndex(tag, ":")], "dash-sandbox/")
	if diff := cmp.Diff(map[string]string{"BUILDKIT_CACHE_MOUNT_NS": slug}, options.BuildArgs); diff != "" {
		t.Errorf("build args (-want +got):\n%s", diff)
	}
	events := h.log.all()
	recorded, built := -1, -1
	for i, event := range events {
		switch event {
		case "record image " + tag:
			recorded = i
		case "build " + tag:
			built = i
		}
	}
	if recorded < 0 || built < recorded {
		t.Errorf("events = %v, want the image recorded before it is built", events)
	}
}

func TestADaemonUpgradeAndAChangedDockerfileBuildAgain(t *testing.T) {
	h := newHarness()
	for _, step := range []struct{ version, dockerfile string }{
		{"1.2.3", fromBase}, {"1.2.4", fromBase}, {"1.2.4", fromBase + "RUN true\n"},
	} {
		h.builder.Version = step.version
		if _, err := h.builder.Build(t.Context(), request(dockerfileRepository(t, step.dockerfile))); err != nil {
			t.Fatalf("Build() failed: %v", err)
		}
	}

	if got := len(h.engine.built()); got != 3 {
		t.Errorf("built %d times, want 3", got)
	}
}

func TestATagThatDoesNotNameTheRepositoryIsBuiltAgain(t *testing.T) {
	h := newHarness()
	dir := dockerfileRepository(t, fromBase)
	if _, err := h.builder.Build(t.Context(), request(dir)); err != nil {
		t.Fatalf("Build() failed: %v", err)
	}
	tag := h.engine.built()[0].options.Tags[0]
	h.engine.hold(tag, map[string]string{"dash.repository": "someone/else"})

	_, err := h.builder.Build(t.Context(), request(dir))

	if err != nil || len(h.engine.built()) != 2 {
		t.Errorf("Build() = %v after %d builds, want another build", err, len(h.engine.built()))
	}
}

func TestAReusedFolderMayUseTheSharedImageButNeverMakesIt(t *testing.T) {
	h := newHarness()
	dir := dockerfileRepository(t, fromBase)
	reused := request(dir)
	reused.ReusedFolder = true

	if _, err := h.builder.Build(t.Context(), reused); err != nil {
		t.Fatalf("Build() of a reused folder failed: %v", err)
	}
	if _, err := h.builder.Build(t.Context(), request(dir)); err != nil {
		t.Fatalf("Build() failed: %v", err)
	}
	if _, err := h.builder.Build(t.Context(), reused); err != nil {
		t.Fatalf("Build() of a reused folder again failed: %v", err)
	}

	builds := h.engine.built()
	if len(builds) != 2 {
		t.Fatalf("built %d times, want the task's own and then the shared one", len(builds))
	}
	own, shared := builds[0].options, builds[1].options
	if !strings.HasPrefix(own.Tags[0], shared.Tags[0]+"-") {
		t.Errorf("tags %q and %q, want a tag of the task's own", own.Tags[0], shared.Tags[0])
	}
	if cmp.Equal(own.BuildArgs, shared.BuildArgs) {
		t.Errorf("build args %v, want cache mounts of the task's own", own.BuildArgs)
	}
}

func TestRepositoriesNeverShareAnImageName(t *testing.T) {
	names := []string{"owner/.github", "owner/github", "owner/a--b", "owner/a-b", "owner-a/b", "owner/A_b.", "o/" + strings.Repeat("long-", 30), "o/..."}
	valid := regexp.MustCompile(`^dash-sandbox/[a-z0-9]+(?:-[a-z0-9]+)*:[a-f0-9]{64}$`)
	seen := map[string]string{}
	for _, name := range names {
		h := newHarness()
		built := request(dockerfileRepository(t, fromBase))
		built.Repository = name
		if _, err := h.builder.Build(t.Context(), built); err != nil {
			t.Fatalf("Build() for %s failed: %v", name, err)
		}
		tag := h.engine.built()[0].options.Tags[0]
		if !valid.MatchString(tag) {
			t.Errorf("tag of %s = %q, want a valid reference", name, tag)
		}
		if other, ok := seen[tag]; ok {
			t.Errorf("%s and %s share the tag %s", name, other, tag)
		}
		seen[tag] = name
	}
}

func TestAnImageTheEngineDidNotLabelIsRemoved(t *testing.T) {
	h := newHarness()
	h.engine.unlabel = true

	_, err := h.builder.Build(t.Context(), request(dockerfileRepository(t, fromBase)))

	wantCode(t, err, sandbox.CodeImageFailed)
	if h.log.count("remove image dash-sandbox/") != 1 {
		t.Errorf("events = %v, want the image removed", h.log.all())
	}
}

func TestAFailedBuildIsAnImageFailure(t *testing.T) {
	h := newHarness()
	h.engine.building = func(context.Context) error {
		return &docker.Error{Op: "build image", Message: "the step failed"}
	}

	_, err := h.builder.Build(t.Context(), request(dockerfileRepository(t, fromBase)))

	if failure := wantCode(t, err, sandbox.CodeImageFailed); !strings.Contains(failure.Message, "the step failed") {
		t.Errorf("message = %q, want the engine's", failure.Message)
	}
	wantNothingLeft(t, h.engine)
}

func TestABuildThatRunsPastItsLimitFailsTheStack(t *testing.T) {
	h := newHarness()
	h.builder.BuildLimit = time.Millisecond
	h.engine.building = func(ctx context.Context) error {
		<-ctx.Done()
		return ctx.Err()
	}

	_, err := h.builder.Build(t.Context(), request(dockerfileRepository(t, fromBase)))

	want := "the image could not be built: the build ran past its limit of 1ms"
	if failure := wantCode(t, err, sandbox.CodeImageFailed); failure.Message != want {
		t.Errorf("message = %q, want %q", failure.Message, want)
	}
	wantNothingLeft(t, h.engine)
}

func TestTheCallersDeadlineDuringABuildIsNotTheBuildLimit(t *testing.T) {
	h := newHarness()
	deadline := &expiringContext{Context: t.Context(), done: make(chan struct{})}
	h.engine.building = func(ctx context.Context) error {
		close(deadline.done)
		<-ctx.Done()
		return ctx.Err()
	}

	_, err := h.builder.Build(deadline, request(dockerfileRepository(t, fromBase)))

	if wantCode(t, err, ""); !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("Build() = %v, want the caller's deadline", err)
	}
	wantNothingLeft(t, h.engine)
}

// expiringContext is a context whose deadline passes when done is closed.
type expiringContext struct {
	context.Context
	done chan struct{}
}

func (c *expiringContext) Done() <-chan struct{} { return c.done }

func (c *expiringContext) Err() error {
	select {
	case <-c.done:
		return context.DeadlineExceeded
	default:
		return nil
	}
}

func TestTwoTasksBuildingOneImageBuildItOnce(t *testing.T) {
	h := newHarness()
	dir := dockerfileRepository(t, fromBase)
	building, release := make(chan struct{}), make(chan struct{})
	h.engine.building = func(context.Context) error {
		building <- struct{}{}
		<-release
		return nil
	}
	results := make(chan error, 3)
	build := func(ctx context.Context, id string) {
		asked := request(dir)
		asked.TaskID = id
		_, err := h.builder.Build(ctx, asked)
		results <- err
	}
	go build(t.Context(), "task-1")
	<-building

	cancelled, cancel := context.WithCancel(t.Context())
	cancel()
	go build(cancelled, "task-2")
	if err := <-results; !errors.Is(err, context.Canceled) {
		t.Errorf("Build() waiting for the first, cancelled = %v, want the cancel", err)
	}
	go build(t.Context(), "task-3")
	close(release)

	for range 2 {
		if err := <-results; err != nil {
			t.Errorf("Build() failed: %v", err)
		}
	}
	if got := len(h.engine.built()); got != 1 {
		t.Errorf("built %d times, want once", got)
	}
}
