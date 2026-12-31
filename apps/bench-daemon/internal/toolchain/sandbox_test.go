package toolchain_test

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

type fakeEngine struct {
	version    docker.Version
	pingErr    error
	versionErr error
}

func (e fakeEngine) Ping(context.Context) error { return e.pingErr }

func (e fakeEngine) Version(context.Context) (docker.Version, error) { return e.version, e.versionErr }

// hungEngine answers only when its context ends.
type hungEngine struct{}

func (hungEngine) Ping(ctx context.Context) error {
	<-ctx.Done()
	return ctx.Err()
}

func (hungEngine) Version(context.Context) (docker.Version, error) { return docker.Version{}, nil }

func ready(name, version string) *standards.BenchInfoV1PayloadTasksSandbox {
	return &standards.BenchInfoV1PayloadTasksSandbox{Ready: true, Runtime: &standards.BenchInfoV1PayloadTasksSandboxRuntime{Name: name, Version: version}}
}

func notReady(reason string, runtime *standards.BenchInfoV1PayloadTasksSandboxRuntime) *standards.BenchInfoV1PayloadTasksSandbox {
	return &standards.BenchInfoV1PayloadTasksSandbox{Reason: &reason, Runtime: runtime}
}

func TestSandboxCheckSaysWhatTheEngineCanDo(t *testing.T) {
	current := docker.Version{Engine: "29.4.0", APIVersion: "1.54", MinAPIVersion: "1.40"}
	orbstack, desktop, old, tooNew := current, current, current, current
	orbstack.KernelVersion = "7.0.11-OrbStack-00360"
	desktop.Platform = "Docker Desktop 4.50.0 (1)"
	old.APIVersion = "1.43"
	tooNew.APIVersion, tooNew.MinAPIVersion = "1.60", "1.52"
	engine := &standards.BenchInfoV1PayloadTasksSandboxRuntime{Name: "Docker Engine", Version: "29.4.0"}
	cases := []struct {
		name   string
		engine toolchain.ContainerEngine
		want   *standards.BenchInfoV1PayloadTasksSandbox
	}{
		{"Docker Engine", fakeEngine{version: current}, ready("Docker Engine", "29.4.0")},
		{"OrbStack", fakeEngine{version: orbstack}, ready("OrbStack", "29.4.0")},
		{"Docker Desktop", fakeEngine{version: desktop}, ready("Docker Desktop", "29.4.0")},
		{"no version", fakeEngine{version: docker.Version{APIVersion: "1.54"}}, &standards.BenchInfoV1PayloadTasksSandbox{Ready: true}},
		{"no engine", fakeEngine{pingErr: docker.ErrUnavailable}, notReady("No container runtime: start OrbStack or Docker", nil)},
		{"gone after the ping", fakeEngine{versionErr: docker.ErrUnavailable}, notReady("No container runtime: start OrbStack or Docker", nil)},
		{"no permission", fakeEngine{pingErr: errors.Join(docker.ErrPermissionDenied, docker.ErrUnavailable)},
			notReady("No access to the container runtime: add this user to the docker group", nil)},
		{"no answer", fakeEngine{pingErr: context.DeadlineExceeded},
			notReady("The container runtime is not answering: restart OrbStack or Docker", nil)},
		{"an error", fakeEngine{pingErr: errors.New("status 500")},
			notReady("The container runtime answered with an error: restart OrbStack or Docker", nil)},
		{"too old", fakeEngine{version: old}, notReady("The container runtime is too old: update OrbStack or Docker", engine)},
		{"too new", fakeEngine{version: tooNew},
			notReady("The container runtime is too new for this bench daemon: update the daemon", engine)},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			check := toolchain.SandboxCheck{Engine: tc.engine}

			if diff := cmp.Diff(tc.want, check.Probe(t.Context())); diff != "" {
				t.Errorf("Probe() (-want +got):\n%s", diff)
			}
			reason, blocked := check.Blocker(t.Context())
			if blocked == tc.want.Ready || (blocked && reason != *tc.want.Reason) {
				t.Errorf("Blocker() = %q, %v; want it to agree with Probe()", reason, blocked)
			}
		})
	}
}

func TestSandboxCheckKeepsAStrangeVersionWithinTheContract(t *testing.T) {
	check := toolchain.SandboxCheck{Engine: fakeEngine{version: docker.Version{Engine: strings.Repeat("é", 400), APIVersion: "1.54"}}}

	got := check.Probe(t.Context())

	if got.Runtime == nil || utf8.RuneCountInString(got.Runtime.Version) != 100 {
		t.Errorf("Probe() runtime = %+v, want a version of 100 runes", got.Runtime)
	}
}

func TestSandboxCheckGivesUpOnAHungEngine(t *testing.T) {
	check := toolchain.SandboxCheck{Engine: hungEngine{}, Limit: 10 * time.Millisecond}

	got := check.Probe(t.Context())

	if got.Ready || got.Reason == nil || !strings.Contains(*got.Reason, "not answering") {
		t.Errorf("Probe() = %+v, want not answering", got)
	}
}

func TestCheckerReadSaysTheSandboxIsReadyOnceTheEngineComesUp(t *testing.T) {
	dir, err := os.MkdirTemp("/tmp", "tc")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	socket := dir + "/docker.sock"
	checker := toolchain.Checker{
		Store:   toolchain.NewStore(t.TempDir()),
		Sandbox: toolchain.SandboxCheck{Engine: docker.New(docker.Sockets{System: socket})},
	}

	before := checker.Read(t.Context())
	if diff := cmp.Diff(notReady("No container runtime: start OrbStack or Docker", nil), before.Sandbox); diff != "" {
		t.Errorf("Read() with no engine and no record, sandbox (-want +got):\n%s", diff)
	}

	listener, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	server := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"Version":"28.0.0","ApiVersion":"1.48"}`)
	})}
	done := make(chan struct{})
	go func() {
		defer close(done)
		_ = server.Serve(listener)
	}()
	t.Cleanup(func() {
		_ = server.Close()
		<-done
	})

	if diff := cmp.Diff(ready("Docker Engine", "28.0.0"), checker.Read(t.Context()).Sandbox); diff != "" {
		t.Errorf("Read() once the engine is up, sandbox (-want +got):\n%s", diff)
	}
}

func TestCheckerReadLeavesTheSandboxOutWithoutAProbe(t *testing.T) {
	got := toolchain.Checker{Store: toolchain.NewStore(t.TempDir())}.Read(t.Context())

	if got.Sandbox != nil {
		t.Errorf("Read() sandbox = %+v, want absent", got.Sandbox)
	}
}

func TestSandboxCheckOfABenchThatRunsTasksInContainers(t *testing.T) {
	cases := map[string]struct {
		components []string
		ready      bool
	}{
		"Docker's engine": {components: []string{"Engine", "containerd"}, ready: true},
		"another engine":  {components: []string{"Podman Engine"}},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			engine := fakeEngine{version: docker.Version{Engine: "29.0", APIVersion: "1.44", MinAPIVersion: "1.24", Components: test.components}}

			got := toolchain.SandboxCheck{Engine: engine, RunsTasks: true}.Probe(t.Context())

			if got.Ready != test.ready || got.RunsTasks == nil || !*got.RunsTasks {
				t.Errorf("Probe() = %+v, want ready %t and runsTasks", got, test.ready)
			}
			if off := (toolchain.SandboxCheck{Engine: engine}).Probe(t.Context()); !off.Ready || off.RunsTasks != nil {
				t.Errorf("Probe() with tasks on the bench = %+v, want ready and no runsTasks", off)
			}
		})
	}
}

func TestSandboxCheckOfADaemonRunAsRootIsNotReady(t *testing.T) {
	engine := fakeEngine{version: docker.Version{Engine: "29.0", APIVersion: "1.44", MinAPIVersion: "1.24", Components: []string{"Engine"}}}

	got := toolchain.SandboxCheck{Engine: engine, RunsTasks: true, AsRoot: true}.Probe(t.Context())

	if got.Ready || got.Reason == nil || !strings.Contains(*got.Reason, "root") {
		t.Errorf("Probe() = %+v, want not ready, saying the daemon runs as root", got)
	}
}

// testedFolders answers what a test of the bench's folders found.
type testedFolders struct {
	err                error
	checked, forgotten int
}

func (f *testedFolders) CheckFolders(context.Context) error {
	f.checked++
	return f.err
}

func (f *testedFolders) ForgetFolders() { f.forgotten++ }

func TestSandboxCheckSaysWhetherTheRuntimeSeesTheBenchsFolders(t *testing.T) {
	engine := fakeEngine{version: docker.Version{Engine: "29.0", APIVersion: "1.44", MinAPIVersion: "1.24", Components: []string{"Engine"}}}
	cases := map[string]struct {
		err    error
		reason string
	}{
		"it does": {},
		"it does not": {
			err:    fmt.Errorf("create the container: %w", docker.ErrMount),
			reason: "The container runtime can't see the bench's folders: share them with it and run it as the bench's user",
		},
		"it has not been tested": {
			err:    toolchain.ErrFoldersUntested,
			reason: "The bench daemon has not yet checked that the container runtime can see the bench's folders",
		},
		"no folder could be made": {
			err:    fmt.Errorf("make a folder: %w", toolchain.ErrNoTestFolder),
			reason: "The bench daemon could not make a folder to check the container runtime with: check its state folders and disk",
		},
		"it is slow":           {err: context.DeadlineExceeded, reason: "The container runtime is not answering: restart OrbStack or Docker"},
		"it is gone":           {err: docker.ErrUnavailable, reason: "No container runtime: start OrbStack or Docker"},
		"it has other trouble": {err: errors.New("status 500"), reason: "The container runtime answered with an error: restart OrbStack or Docker"},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			check := toolchain.SandboxCheck{Engine: engine, Folders: &testedFolders{err: test.err}, RunsTasks: true}

			got := check.Probe(t.Context())

			reason := ""
			if got.Reason != nil {
				reason = *got.Reason
			}
			if got.Ready != (test.reason == "") || reason != test.reason || utf8.RuneCountInString(reason) > 500 {
				t.Errorf("Probe() = ready %t, %q, want %q", got.Ready, reason, test.reason)
			}
		})
	}
}

func TestSandboxCheckForgetsTheFoldersTestWhenTheEngineGoes(t *testing.T) {
	folders := &testedFolders{}

	toolchain.SandboxCheck{Engine: fakeEngine{pingErr: docker.ErrUnavailable}, Folders: folders, RunsTasks: true}.Probe(t.Context())

	if folders.forgotten != 1 || folders.checked != 0 {
		t.Errorf("forgot %d times and checked %d, want 1 and 0", folders.forgotten, folders.checked)
	}
}
