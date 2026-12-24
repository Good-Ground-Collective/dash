package tasks_test

import (
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

func epicMission(ticketsInFlight int) standards.TaskAssignedV1PayloadMission {
	return standards.TaskAssignedV1PayloadMission{
		Scope:           standards.TaskAssignedV1PayloadMissionScopeEpic,
		ID:              "1197",
		TicketsInFlight: ticketsInFlight,
	}
}

// newMissionBench is a bench of four slots, with a state folder it can write to
// and a flight-rules in a folder of its own.
func newMissionBench(t *testing.T, behaviour string) (b *bench, stateDir string) {
	t.Helper()

	b = newBench(t, behaviour)
	b.server.SetCapacity(4)
	stateDir = t.TempDir()
	b.supervisor.Env = staticEnv{tasks.Environment{
		ClaudePath:      "/tools/claude",
		ToolDirs:        []string{"/tools/node"},
		FlightRulesPath: "/rules/bin/flight-rules",
		AgenticStateDir: b.agentic,
		DashStateDir:    stateDir,
	}}
	environ := b.supervisor.Environ
	b.supervisor.Environ = func() []string { return append(environ(), "FLIGHT_RULES_CONFIG=/inherited.md") }
	return b, stateDir
}

func runnerSaw(t *testing.T, b *bench, taskID string) (start map[string]any, env map[string]string) {
	t.Helper()

	if err := json.Unmarshal([]byte(b.file("start-"+taskID+".json")), &start); err != nil {
		t.Fatalf("decode the start line: %v", err)
	}
	if err := json.Unmarshal([]byte(b.file("env-"+taskID+".json")), &env); err != nil {
		t.Fatalf("decode the environment: %v", err)
	}
	return start, env
}

func TestSupervisorGivesAMissionRunnerItsMissionAndConfig(t *testing.T) {
	b, stateDir := newMissionBench(t, "done")
	taskID := b.server.QueueMission("Run the epic.", epicMission(3))
	b.start()
	b.waitForResult()

	start, env := runnerSaw(t, b, taskID)

	if diff := cmp.Diff(map[string]any{"scope": "epic", "id": "1197"}, start["mission"]); diff != "" {
		t.Errorf("start line mission differs (-want +got):\n%s", diff)
	}
	path := env["FLIGHT_RULES_CONFIG"]
	if filepath.Base(path) != "flight-rules.local.md" || filepath.Dir(filepath.Dir(path)) != filepath.Join(stateDir, "mission-config") {
		t.Errorf("FLIGHT_RULES_CONFIG = %q, want flight-rules.local.md in a task folder under %s", path, stateDir)
	}
	want := map[string]string{
		"CONFIG_CONTENT": "---\nmaxTicketsInFlight: 3\n---\n",
		"CONFIG_MODE":    "600",
		"PATH":           "/tools/node" + string(os.PathListSeparator) + "/rules/bin" + string(os.PathListSeparator) + "/usr/bin",
	}
	got := map[string]string{}
	for name := range want {
		got[name] = env[name]
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("mission runner environment differs (-want +got):\n%s", diff)
	}
	waitFor(t, "the mission config to be removed", func() bool {
		_, err := os.Stat(filepath.Dir(path))
		return errors.Is(err, fs.ErrNotExist)
	})
}

func TestSupervisorGivesAPlainRunnerNoMissionOrConfig(t *testing.T) {
	b, _ := newMissionBench(t, "done")
	taskID := b.server.QueueChat("Are you there?")
	b.start()
	b.waitForResult()

	start, env := runnerSaw(t, b, taskID)

	if mission, ok := start["mission"]; ok {
		t.Errorf("start line mission = %v, want none for a plain chat", mission)
	}
	if path, ok := env["FLIGHT_RULES_CONFIG"]; ok {
		t.Errorf("FLIGHT_RULES_CONFIG = %q, want the inherited one stripped", path)
	}
	if want := "/tools/node" + string(os.PathListSeparator) + "/usr/bin"; env["PATH"] != want {
		t.Errorf("PATH = %q, want %q", env["PATH"], want)
	}
}

func TestSupervisorReportsAChatWithAResultLineDone(t *testing.T) {
	cases := []struct {
		name  string
		queue func(*bench) string
	}{
		{name: "a plain chat", queue: func(b *bench) string { return b.server.QueueChat("Are you there?") }},
		{name: "a mission", queue: func(b *bench) string { return b.server.QueueMission("Run the epic.", epicMission(1)) }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b, _ := newMissionBench(t, "done")
			taskID := tc.queue(b)
			b.start()

			got := b.waitForResult().Payload

			if got.TaskID != taskID || got.Outcome != standards.TaskResultV1PayloadOutcomeDone {
				t.Errorf("result = task %q %q %+v, want %q done", got.TaskID, got.Outcome, got.Failure, taskID)
			}
		})
	}
}

func TestSupervisorFailsAMissionWithoutFlightRulesBeforeStartingARunner(t *testing.T) {
	b := newBench(t, "done")
	b.server.SetCapacity(4)
	b.server.QueueMission("Run the epic.", epicMission(1))
	b.start()

	got := b.waitForResult().Payload

	want := &standards.TaskResultV1PayloadFailure{
		Code:    "toolchain_missing",
		Message: "flight-rules was not found on this bench, so it cannot run a mission",
	}
	if diff := cmp.Diff(want, got.Failure); diff != "" {
		t.Errorf("failure differs (-want +got):\n%s", diff)
	}
	if started := b.runner.started(); started != 0 {
		t.Errorf("started %d runners, want 0", started)
	}
}

func TestSupervisorDoesNotStopAMissionForSilence(t *testing.T) {
	b, _ := newMissionBench(t, "quiet-then-idle")
	b.link.limits = &standards.TaskAssignedV1PayloadLimits{MaxRunSeconds: 1800, PermissionWaitSeconds: 900, SilenceLimitSeconds: new(1)}
	taskID := b.server.QueueMission("Run the epic.", epicMission(1))
	b.start()

	waitFor(t, "the mission to be reported resumable", func() bool { return b.server.IsResumable(taskID) })

	if results := b.server.TaskResults(); len(results) != 0 {
		t.Errorf("results = %s, want none for a mission that stayed quiet past its silence limit", results)
	}
}

func TestSupervisorStopsAMissionWhosePermissionPromptNeverSettles(t *testing.T) {
	b, _ := newMissionBench(t, "permission-stuck")
	busy := &tasks.Busy{}
	b.supervisor.Busy = busy
	b.link.limits = &standards.TaskAssignedV1PayloadLimits{MaxRunSeconds: 1800, PermissionWaitSeconds: 1, SilenceLimitSeconds: new(1)}
	b.server.QueueMission("Run the epic.", epicMission(1))
	b.start()

	waitFor(t, "the permission wait to fail the mission, got no result, want failed silence_limit", func() bool { return len(b.server.TaskResults()) > 0 })
	got := b.waitForResult().Payload

	if got.Outcome != standards.TaskResultV1PayloadOutcomeFailed || got.Failure == nil || got.Failure.Code != "silence_limit" {
		t.Errorf("result = %q %+v, want failed silence_limit once the permission wait passes", got.Outcome, got.Failure)
	}
	if started := b.runner.started(); started != 1 {
		t.Errorf("started %d runners, want 1, so that the prompt and not the preparation ran out the limit", started)
	}
	waitFor(t, "the mission to give up its slots", func() bool { return busy.Running() == 0 })
}

func TestSupervisorTakesItsSlotLimitFromTheOffers(t *testing.T) {
	cases := []struct {
		name     string
		capacity int
		want     int
	}{
		{name: "two when Dash does not say", want: 2},
		{name: "the capacity Dash says", capacity: 3, want: 3},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBench(t, "wait-for-cancel")
			b.server.SetCapacity(tc.capacity)
			ids := []string{b.server.QueueTask("one"), b.server.QueueTask("two"), b.server.QueueTask("three"), b.server.QueueTask("four")}
			b.link.offerAll = ids
			b.start()

			waitFor(t, "the runners", func() bool { return b.runner.started() >= tc.want })
			time.Sleep(100 * time.Millisecond)

			if diff := cmp.Diff(ids[:tc.want], b.link.claimed()); diff != "" {
				t.Errorf("claims with capacity %d differ (-want +got):\n%s", tc.capacity, diff)
			}
		})
	}
}

func TestSupervisorHoldsAMissionsWeightInSlotsUntilItEnds(t *testing.T) {
	b, _ := newMissionBench(t, "wait-for-cancel")
	busy := &tasks.Busy{}
	b.supervisor.Busy = busy
	ids := []string{b.server.QueueMission("Run the epic.", epicMission(2)), b.server.QueueTask("one"), b.server.QueueTask("two")}
	b.link.offerAll = ids
	b.start()

	waitFor(t, "two runners", func() bool { return b.runner.started() >= 2 })
	time.Sleep(100 * time.Millisecond)

	if diff := cmp.Diff(ids[:2], b.link.claimed()); diff != "" {
		t.Errorf("claims beside a weight-3 mission on 4 slots differ (-want +got):\n%s", diff)
	}
	if got := busy.Running(); got != 4 {
		t.Errorf("Running() = %d, want 4", got)
	}

	for _, id := range ids {
		b.server.RequestTaskCancel(id)
	}
	waitFor(t, "every slot to be given back", func() bool { return busy.Running() == 0 })
}
