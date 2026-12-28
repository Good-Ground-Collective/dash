package tasks_test

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const requestID = "0190f0a0-0000-7000-8000-000000000001"

// askForService is the fake runner of the tests of requests for services. As
// "ask-then-done" it finishes once it is answered, as "ask-then-wait" it waits
// for a cancel, as "ask-then-done-when-told" it finishes once the test leaves a
// finish file, and as "ask-on-resume" it goes idle and asks in its next life.
func askForService(behaviour string, stdin *bufio.Reader, out, taskID string) int {
	line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
	if behaviour == "ask-on-resume" && countLives(out, taskID) == 0 {
		keep(out, "life-"+taskID+"-1", "")
		line(`{"type":"idle","sessionId":"session-1"}`)
		return 0
	}

	root := os.Getenv("AGENTIC_STATE_DIR")
	sessions := []string{"session-1"}
	if behaviour == "ask-on-resume" {
		sessions = append(sessions, "someone-else")
	}
	for _, session := range sessions {
		services := filepath.Join(root, session, "services")
		request := `{"schemaVersion":"1.0","kind":"sandbox.service-request","id":"` + requestID + `","emittedAt":"2026-12-01T09:00:00.000Z","payload":{"service":"postgres","reason":"tests"}}`
		if err := os.MkdirAll(services, 0o700); err != nil {
			return 2
		}
		temporary := filepath.Join(services, ".request.tmp")
		if err := errors.Join(os.WriteFile(temporary, []byte(request), 0o600), os.Rename(temporary, filepath.Join(services, requestID+".request.json"))); err != nil {
			return 2
		}
	}
	if behaviour == "ask-then-wait" {
		return waitForCancel(stdin, out, taskID)
	}
	go func() {
		_, _ = io.Copy(io.Discard, stdin)
		os.Exit(2)
	}()

	awaited := filepath.Join(root, "session-1", "services", requestID+".reply.json")
	if behaviour == "ask-then-done-when-told" {
		awaited = filepath.Join(out, "finish")
	}
	for {
		content, err := os.ReadFile(awaited)
		if err == nil {
			keep(out, "reply-"+taskID+".json", string(content))
			break
		}
		time.Sleep(5 * time.Millisecond)
	}
	line(`{"type":"result","outcome":"done","sessionId":"session-1","answer":"ok","errors":[],"durationMs":10}`)
	return 0
}

// serviceEngine is an engine for stacks whose containers are all healthy. With
// hang set, a pull goes on until its context ends.
type serviceEngine struct {
	docker.Engine
	hang bool

	mu      sync.Mutex
	calls   []string
	created []string
}

func (e *serviceEngine) note(call string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.calls = append(e.calls, call)
}

func (e *serviceEngine) made() (calls, created []string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	return slices.Clone(e.calls), slices.Clone(e.created)
}

func (e *serviceEngine) Info(context.Context) (docker.Info, error) { return docker.Info{CPUs: 4}, nil }

func (e *serviceEngine) InspectImage(context.Context, string) (docker.Image, error) {
	return docker.Image{ID: "image"}, nil
}

func (e *serviceEngine) PullImage(ctx context.Context, _ string, _ func(docker.Progress)) error {
	e.note("pull")
	if !e.hang {
		return nil
	}
	<-ctx.Done()
	e.note("pull ended")
	return ctx.Err()
}

func (e *serviceEngine) CreateNetwork(context.Context, docker.NetworkSpec) (string, error) {
	return "network", nil
}

func (e *serviceEngine) ListNetworks(context.Context, map[string]string) ([]docker.Network, error) {
	return nil, nil
}

func (e *serviceEngine) CreateContainer(_ context.Context, spec docker.ContainerSpec) (docker.Created, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.created = append(e.created, spec.Name)
	return docker.Created{ID: spec.Name}, nil
}

func (e *serviceEngine) StartContainer(context.Context, string) error { return nil }

func (e *serviceEngine) InspectContainer(context.Context, string) (docker.Container, error) {
	return docker.Container{Running: true, Health: "healthy"}, nil
}

func (e *serviceEngine) ListContainers(context.Context, map[string]string) ([]docker.ContainerSummary, error) {
	return nil, nil
}

type nopRecorder struct{}

func (nopRecorder) RecordNetwork(string, string) error   { return nil }
func (nopRecorder) RecordContainer(string, string) error { return nil }
func (nopRecorder) RecordImage(string, string) error     { return nil }
func (nopRecorder) RecordRunImage(string, string) error  { return nil }
func (nopRecorder) ForgetStack(string) error             { return nil }

// releasedStacks is a real builder over the fake engine that notes the release.
type releasedStacks struct {
	*sandbox.Builder
	engine *serviceEngine
}

func (s releasedStacks) Release(ctx context.Context, stack *sandbox.Stack) error {
	err := s.Builder.Release(ctx, stack)
	s.engine.note("released")
	return err
}

func boxedBench(t *testing.T, behaviour string) (*bench, *serviceEngine) {
	t.Helper()

	b := newBench(t, behaviour)
	engine := &serviceEngine{}
	b.supervisor.Stacks = releasedStacks{engine: engine, Builder: &sandbox.Builder{
		Engine: engine, Records: nopRecorder{}, Version: "dev", DevelopmentImage: "base", HealthPoll: time.Millisecond,
		Caps: func() (sandbox.Caps, error) { return sandbox.Caps{CPUs: 1, MemoryBytes: 1 << 30, PIDs: 100}, nil },
	}}
	return b, engine
}

func replyTo(t *testing.T, b *bench, taskID string) standards.SandboxServiceReplyV1Payload {
	t.Helper()

	var reply standards.SandboxServiceReplyV1
	if err := json.Unmarshal([]byte(b.file("reply-"+taskID+".json")), &reply); err != nil {
		t.Fatalf("decode the reply: %v", err)
	}
	return reply.Payload
}

func TestSupervisorRefusesAServiceToAHostRun(t *testing.T) {
	b := newBench(t, "ask-then-done")
	taskID := b.server.QueueTask("on the host")
	b.start()

	reply := replyTo(t, b, taskID)

	if reply.Outcome != "refused" || reply.Reason == nil || *reply.Reason != "not-boxed" {
		t.Errorf("reply = %+v, want not-boxed", reply)
	}
	b.waitForResult()
}

func TestSupervisorAddsAServiceToARunWithAStack(t *testing.T) {
	b, engine := boxedBench(t, "ask-then-done")
	taskID := b.server.QueueTask("boxed")
	b.start()

	reply := replyTo(t, b, taskID)

	if reply.Outcome != "started" || reply.Host == nil || *reply.Host != "postgres" || reply.Port == nil || *reply.Port != 5432 {
		t.Errorf("reply = %+v, want postgres:5432", reply)
	}
	b.waitForResult()
	if _, created := engine.made(); !slices.Equal(created, []string{"dash-task-" + taskID + ".postgres"}) {
		t.Errorf("created %v, want the service", created)
	}
	want := "task " + taskID + ": added the service postgres"
	if !strings.Contains(b.output.String(), want) {
		t.Errorf("output = %q, want %q", b.output.String(), want)
	}
}

func TestSupervisorRefusesAChatOnTheBenchWideRootsAndLooksAtItsSessionAlone(t *testing.T) {
	b, engine := boxedBench(t, "ask-on-resume")
	states := b.supervisor.States
	chat := b.server.QueueChat("Hello?")
	stop := b.start()
	waitFor(t, "the chat to be resumable", func() bool { return b.server.IsResumable(chat) })
	stop()
	if err := errors.Join(states.End(chat), os.RemoveAll(states.Dir)); err != nil {
		t.Fatal(err)
	}

	b.server.ResumeChat(chat)
	b.start()
	reply := replyTo(t, b, chat)

	if reply.Outcome != "refused" || reply.Reason == nil || *reply.Reason != "not-boxed" {
		t.Errorf("reply = %+v, want not-boxed", reply)
	}
	other := filepath.Join(b.agentic, "someone-else", "services")
	if _, err := os.Stat(filepath.Join(other, requestID+".request.json")); err != nil {
		t.Errorf("the other session's request: %v, want it left alone", err)
	}
	if _, err := os.Stat(filepath.Join(other, requestID+".reply.json")); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("the other session's reply: %v, want none", err)
	}
	if calls, _ := engine.made(); slices.Contains(calls, "pull") {
		t.Errorf("calls = %v, want no service started", calls)
	}
}

func TestSupervisorLeavesNoTraceOfServicesOnARunThatAsksForNone(t *testing.T) {
	b, engine := boxedBench(t, "done")
	taskID := b.server.QueueTask("boxed")
	b.start()

	b.waitForResult()
	waitFor(t, "the release", func() bool { return b.workspaces.wasReleased(taskID) })

	state, held, err := b.supervisor.States.State(taskID)
	if err != nil {
		t.Fatal(err)
	}
	if held {
		found, err := filepath.Glob(filepath.Join(state.MailboxRoot(), "*", "services"))
		if err != nil || len(found) != 0 {
			t.Errorf("services folders = %v, %v, want none", found, err)
		}
	}
	if strings.Contains(b.output.String(), "service") {
		t.Errorf("output = %q, want nothing about services", b.output.String())
	}
	if calls, created := engine.made(); !slices.Equal(calls, []string{"released"}) || len(created) != 0 {
		t.Errorf("calls = %v, created %v, want no call for a service", calls, created)
	}
}

func TestSupervisorStopsAStartInFlightHoweverTheTaskEnds(t *testing.T) {
	var limits <-chan *time.Timer
	cases := []struct {
		name, behaviour string
		setup           func(b *bench)
		end             func(b *bench, taskID string, stop func())
	}{
		{"the task is done", "ask-then-done-when-told", nil, func(b *bench, _ string, _ func()) {
			keep(b.out, "finish", "now")
		}},
		{"the owner cancels", "ask-then-wait", nil, func(b *bench, taskID string, _ func()) {
			b.server.RequestTaskCancel(taskID)
		}},
		{"the lease is lost", "ask-then-wait", nil, func(b *bench, taskID string, _ func()) {
			b.server.ExpireTaskLease(taskID)
		}},
		{"the daemon stops", "ask-then-wait", nil, func(_ *bench, _ string, stop func()) {
			stop()
		}},
		{"the time limit passes", "ask-then-wait", func(b *bench) {
			limits = holdTheLimit(b)
		}, func(*bench, string, func()) {
			(<-limits).Reset(0)
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b, engine := boxedBench(t, tc.behaviour)
			engine.hang = true
			if tc.setup != nil {
				tc.setup(b)
			}
			taskID := b.server.QueueTask("boxed")
			stop := b.start()
			waitFor(t, "the pull", func() bool {
				calls, _ := engine.made()
				return slices.Contains(calls, "pull")
			})

			tc.end(b, taskID, stop)

			waitFor(t, "the release", func() bool { return b.workspaces.wasReleased(taskID) })
			calls, created := engine.made()
			want := []string{"pull", "pull ended", "released"}
			if fmt.Sprint(calls) != fmt.Sprint(want) || len(created) != 0 {
				t.Errorf("calls = %v, created %v, want %v and nothing created", calls, created, want)
			}
		})
	}
}
