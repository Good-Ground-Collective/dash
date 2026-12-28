package tasks_test

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

func (b *bench) boxedTask(question string) string {
	b.t.Helper()

	taskID := b.server.QueueTask(question)
	if _, err := b.supervisor.States.OpenBoxed(taskID); err != nil {
		b.t.Fatal(err)
	}
	return taskID
}

func TestSupervisorDoesNotAdoptASessionABoxedRunMayNotTake(t *testing.T) {
	b := newBench(t, "done")
	if _, err := b.supervisor.States.Open("task-other"); err != nil {
		t.Fatal(err)
	}
	if err := b.supervisor.States.Bind("task-other", "session-1"); err != nil {
		t.Fatal(err)
	}
	b.boxedTask("forged")

	b.start()
	got := b.waitForResult().Payload

	if got.SessionID != nil {
		t.Errorf("result session = %q, want none", *got.SessionID)
	}
	for _, update := range b.updates() {
		if update.Payload.SessionID != nil {
			t.Errorf("update session = %q, want none", *update.Payload.SessionID)
		}
	}
	if said := b.output.String(); strings.Count(said, `not taking the session "session-1"`) != 1 {
		t.Errorf("output = %s, want the refusal said once", said)
	}
}

func TestSupervisorGivesOnlyABoxedRunNoTelemetrySettings(t *testing.T) {
	for _, boxed := range []bool{false, true} {
		b := newBench(t, "done")
		environ := b.supervisor.Environ
		b.supervisor.Environ = func() []string {
			return append(environ(), wholeEnvironmentVariable+"=1", "CLAUDE_CODE_ENABLE_TELEMETRY=1", "OTEL_EXPORTER_OTLP_HEADERS=fake", "OTEL_LOGS_EXPORTER=otlp")
		}
		taskID := b.server.QueueTask("telemetry")
		if boxed {
			if _, err := b.supervisor.States.OpenBoxed(taskID); err != nil {
				t.Fatal(err)
			}
		}

		b.start()
		b.waitForResult()

		var entries []string
		if err := json.Unmarshal([]byte(b.file("environ-"+taskID+".json")), &entries); err != nil {
			t.Fatal(err)
		}
		env := map[string]string{}
		for _, entry := range entries {
			name, value, _ := strings.Cut(entry, "=")
			env[name] = value
		}
		for _, name := range []string{"CLAUDE_CODE_ENABLE_TELEMETRY", "OTEL_EXPORTER_OTLP_HEADERS", "OTEL_LOGS_EXPORTER"} {
			if _, set := env[name]; set == boxed {
				t.Errorf("boxed %t: %s set = %t", boxed, name, set)
			}
		}
		if env["OTEL_RESOURCE_ATTRIBUTES"] != "dash.claude_token_id=personal-token-1" {
			t.Errorf("boxed %t: OTEL_RESOURCE_ATTRIBUTES = %q, want the identity's own", boxed, env["OTEL_RESOURCE_ATTRIBUTES"])
		}
	}
}

// stuckStacks is a fakeStacks whose removal fails until it is let through.
type stuckStacks struct {
	fakeStacks

	removing sync.Mutex
	attempts int
	gone     bool
}

func (s *stuckStacks) Remove(context.Context, string) error {
	s.removing.Lock()
	defer s.removing.Unlock()
	s.attempts++
	if s.gone {
		return nil
	}
	return errors.New("the engine does not answer")
}

func (s *stuckStacks) tried() int {
	s.removing.Lock()
	defer s.removing.Unlock()
	return s.attempts
}

func TestSupervisorKeepsABoxedRunsStateUntilItsContainersAreGone(t *testing.T) {
	b := newBench(t, "done")
	stacks := &stuckStacks{}
	var clock sync.Mutex
	now := time.Now()
	b.supervisor.Clock = func() time.Time {
		clock.Lock()
		defer clock.Unlock()
		return now
	}
	b.supervisor.Stacks = stacks
	taskID := b.boxedTask("stuck")

	b.start()
	b.waitForResult()
	waitFor(t, "a removal to be tried", func() bool { return stacks.tried() > 0 })
	polls := b.link.fetched()
	waitFor(t, "more polls", func() bool { return b.link.fetched() > polls+5 })

	if got := stacks.tried(); got != 1 {
		t.Errorf("removal was tried %d times within a minute, want once", got)
	}
	if b.stateRoots(taskID).Ended() {
		t.Error("the state ended while the containers may be running")
	}

	stacks.removing.Lock()
	stacks.gone = true
	stacks.removing.Unlock()
	clock.Lock()
	now = now.Add(time.Minute)
	clock.Unlock()
	b.waitForEndedState(taskID)

	if got := strings.Count(b.output.String(), "keeping the run's state until its containers are gone"); got != 1 {
		t.Errorf("keeping the state was said %d times, want once", got)
	}
	if !slices.Contains(b.link.claimed(), taskID) {
		t.Errorf("claimed = %v, want %s", b.link.claimed(), taskID)
	}
}

// clonedWorkspaces says each chat's folder was added to the owner's clone.
type clonedWorkspaces struct{ *watchedWorkspaces }

func (w clonedWorkspaces) Sessions(ctx context.Context) ([]tasks.LedgerEntry, error) {
	chats, err := w.watchedWorkspaces.Sessions(ctx)
	for i := range chats {
		chats[i].Clone = "/owners/clone"
	}
	return chats, err
}

func TestSupervisorRecordsTheAssignedMissionInTheRunsState(t *testing.T) {
	b, _ := newMissionBench(t, "done")
	b.supervisor.Workspaces = clonedWorkspaces{b.workspaces}
	taskID := b.server.QueueMission("Run the epic.", epicMission(1))
	if _, err := b.supervisor.States.OpenBoxed(taskID); err != nil {
		t.Fatal(err)
	}

	b.start()
	b.waitForResult()

	want := &runstate.Mission{Kind: "epic", ID: "1197", Clone: "/owners/clone"}
	if diff := cmp.Diff(want, b.stateRoots(taskID).Mission); diff != "" {
		t.Errorf("mission (-want +got):\n%s", diff)
	}
}
