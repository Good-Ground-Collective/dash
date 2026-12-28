package docker_test

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"runtime/pprof"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

const (
	builtLine     = `{"id":"moby.image.id","aux":{"ID":"sha256:ab"}}` + "\n"
	cancelledLine = `{"errorDetail":{"code":1,"message":"context canceled"},"error":"context canceled"}` + "\n"
)

// buildingEngine runs each build until it is cancelled or its request dropped.
type buildingEngine struct {
	// forgets is how many cancels of a build the engine accepts without acting
	// on them.
	forgets int
	// mute leaves every cancel without an answer.
	mute bool

	// started is told of each build whose context has arrived, and dropped of
	// each whose request ended before the build did.
	started, dropped chan struct{}

	mu         sync.Mutex
	builds     []string
	cancels    []string
	forgotten  map[string]int
	cancelling map[string]chan struct{}
}

func newBuildingEngine() *buildingEngine {
	return &buildingEngine{
		started: make(chan struct{}, 4), dropped: make(chan struct{}, 4),
		forgotten: map[string]int{}, cancelling: map[string]chan struct{}{},
	}
}

func (e *buildingEngine) serve(w http.ResponseWriter, r *http.Request) {
	_, _ = io.Copy(io.Discard, r.Body)
	if strings.HasSuffix(r.URL.Path, "/build/cancel") {
		e.cancel(r)
		return
	}

	id, stop := r.URL.Query().Get("buildid"), make(chan struct{})
	e.mu.Lock()
	e.builds, e.cancelling[id] = append(e.builds, id), stop
	e.mu.Unlock()
	_, _ = io.WriteString(w, trace)
	_ = http.NewResponseController(w).Flush()
	e.started <- struct{}{}

	select {
	case <-stop:
		_, _ = io.WriteString(w, cancelledLine)
	case <-r.Context().Done():
		e.dropped <- struct{}{}
	}
}

func (e *buildingEngine) cancel(r *http.Request) {
	id := r.URL.Query().Get("id")
	e.mu.Lock()
	e.cancels = append(e.cancels, id)
	if e.forgotten[id] == e.forgets && e.cancelling[id] != nil {
		close(e.cancelling[id])
		delete(e.cancelling, id)
	}
	e.forgotten[id]++
	e.mu.Unlock()
	if e.mute {
		<-r.Context().Done()
	}
}

func (e *buildingEngine) asked() (builds, cancels []string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	return slices.Clone(e.builds), slices.Clone(e.cancels)
}

// cancelOnceStarted builds with a context cancelled when the engine has the
// whole build.
func cancelOnceStarted(t *testing.T, engine *buildingEngine, client *docker.Client) error {
	t.Helper()

	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	go func() {
		<-engine.started
		cancel()
	}()
	return only(build(ctx, client))
}

// expiringContext is a context whose deadline passes when passed is closed.
type expiringContext struct {
	context.Context
	passed chan struct{}
}

func (c *expiringContext) Done() <-chan struct{} { return c.passed }

func (c *expiringContext) Err() error {
	select {
	case <-c.passed:
		return context.DeadlineExceeded
	default:
		return nil
	}
}

func TestAStoppedBuildIsCancelledInTheEngineByItsID(t *testing.T) {
	cases := []struct {
		name string
		stop func(t *testing.T, engine *buildingEngine, client *docker.Client) error
		want error
	}{
		{"the caller's cancel", cancelOnceStarted, context.Canceled},
		{"the caller's deadline", func(t *testing.T, engine *buildingEngine, client *docker.Client) error {
			ctx := &expiringContext{Context: t.Context(), passed: make(chan struct{})}
			go func() {
				<-engine.started
				close(ctx.passed)
			}()
			return only(build(ctx, client))
		}, context.DeadlineExceeded},
		{"the client's own limit", func(t *testing.T, _ *buildingEngine, client *docker.Client) error {
			client.LongCallTimeout = 500 * time.Millisecond
			return only(build(t.Context(), client))
		}, context.DeadlineExceeded},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			engine := newBuildingEngine()
			client := fakeEngine(t, engine.serve)
			client.BuildCancelLimit = time.Hour

			err := tc.stop(t, engine, client)

			wantStopped(t, err, tc.want, "build image")
			builds, cancels := engine.asked()
			if len(builds) != 1 || builds[0] == "" || !slices.Contains(cancels, builds[0]) {
				t.Fatalf("builds = %q, cancels = %q, want the build's own ID cancelled", builds, cancels)
			}
			if strings.Contains(err.Error(), builds[0]) {
				t.Error("the error holds the build's ID")
			}
		})
	}
}

func TestEachBuildHasAnIDOfItsOwn(t *testing.T) {
	engine := newBuildingEngine()
	client := fakeEngine(t, engine.serve)
	client.BuildCancelLimit = time.Hour

	for range 2 {
		wantStopped(t, cancelOnceStarted(t, engine, client), context.Canceled, "build image")
	}

	if builds, _ := engine.asked(); len(builds) != 2 || builds[0] == builds[1] {
		t.Errorf("build IDs = %q, want two that differ", builds)
	}
}

func TestACancelTheEngineForgotIsRepeatedWhileTheRequestStaysOpen(t *testing.T) {
	engine := newBuildingEngine()
	engine.forgets = 2
	client := fakeEngine(t, engine.serve)
	client.BuildCancelLimit = time.Hour

	err := cancelOnceStarted(t, engine, client)

	wantStopped(t, err, context.Canceled, "build image")
	if _, cancels := engine.asked(); len(cancels) < 3 {
		t.Errorf("%d cancels, want them repeated until the third ended the build", len(cancels))
	}
	if len(engine.dropped) != 0 {
		t.Error("the build's request was dropped before the build ended")
	}
}

func TestABuildTheEngineNeverEndsIsGivenUp(t *testing.T) {
	cases := map[string]bool{"it accepts each cancel": false, "it answers no cancel": true}
	for name, mute := range cases {
		t.Run(name, func(t *testing.T) {
			engine := newBuildingEngine()
			engine.forgets, engine.mute = 1<<30, mute
			client := fakeEngine(t, engine.serve)
			client.BuildCancelLimit = 250 * time.Millisecond

			err := cancelOnceStarted(t, engine, client)

			wantStopped(t, err, context.Canceled, "build image")
			<-engine.dropped
			if _, cancels := engine.asked(); len(cancels) == 0 {
				t.Error("no cancel was sent")
			}
			var stacks bytes.Buffer
			if err := pprof.Lookup("goroutine").WriteTo(&stacks, 2); err != nil {
				t.Fatal(err)
			}
			if strings.Contains(stacks.String(), "cancelBuild") {
				t.Errorf("a goroutine still cancels the build:\n%s", stacks.String())
			}
		})
	}
}

func TestABuildThatEndsByItselfIsNotCancelled(t *testing.T) {
	cases := []struct {
		name    string
		status  int
		body    string
		succeed bool
	}{
		{"built", http.StatusOK, trace + builtLine, true},
		{"failed", http.StatusOK, trace + `{"error":"exit code: 1"}` + "\n", false},
		{"refused", http.StatusBadRequest, `{"message":"no"}`, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			client := fakeEngine(t, func(w http.ResponseWriter, r *http.Request) {
				if strings.HasSuffix(r.URL.Path, "/build/cancel") {
					t.Error("a cancel was sent")
				}
				answer(tc.status, tc.body)(w, r)
			})

			if _, err := build(t.Context(), client); (err == nil) != tc.succeed {
				t.Errorf("BuildImage() = %v, want success %v", err, tc.succeed)
			}
		})
	}
}

func TestABuildStoppedBeforeItBeganIsNotSent(t *testing.T) {
	client := fakeEngine(t, uncalled(t))
	ctx, cancel := context.WithCancel(t.Context())
	cancel()

	wantStopped(t, only(build(ctx, client)), context.Canceled, "build image")
}

func TestARefusalNamingTheBuildIDDoesNotShowIt(t *testing.T) {
	var id string
	client := fakeEngine(t, func(w http.ResponseWriter, r *http.Request) {
		id = r.URL.Query().Get("buildid")
		answer(http.StatusBadRequest, `{"message":"no build `+id+`"}`)(w, r)
	})

	_, err := build(t.Context(), client)

	if err == nil || errors.Is(err, context.Canceled) || strings.Contains(err.Error(), id) {
		t.Errorf("BuildImage() = %v, want a refusal without the ID", err)
	}
}

func TestOnlyABuildWithoutANetworkAsksForOne(t *testing.T) {
	for want, none := range map[string]bool{"": false, "none": true} {
		var asked string
		client := fakeEngine(t, func(w http.ResponseWriter, r *http.Request) {
			asked = r.URL.Query().Get("networkmode")
			answer(http.StatusOK, builtLine)(w, r)
		})

		_, err := client.BuildImage(t.Context(), docker.BuildOptions{Context: strings.NewReader("tar"), NoNetwork: none})

		if err != nil || asked != want {
			t.Errorf("NoNetwork %t: networkmode = %q, %v, want %q", none, asked, err, want)
		}
	}
}
