package tasks_test

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

func TestSupervisorReportsADoneTask(t *testing.T) {
	b := newBench(t, "done")
	taskID := b.server.QueueTask("Why is the sky blue?")
	b.start()

	got := b.waitForResult().Payload
	if got.TaskID != taskID || got.ClaimID != "claim-"+taskID {
		t.Errorf("result is for task %q claim %q, want task %q claim %q", got.TaskID, got.ClaimID, taskID, "claim-"+taskID)
	}
	if got.Outcome != standards.TaskResultV1PayloadOutcomeDone || got.Failure != nil {
		t.Errorf("result outcome = %q, failure = %v, want done without failure", got.Outcome, got.Failure)
	}
	if got.Answer == nil || *got.Answer != "Because." {
		t.Errorf("result answer = %v, want Because.", got.Answer)
	}
	if got.ArtifactID == nil || *got.ArtifactID != "artifact-1" || got.ArtifactVersion == nil || *got.ArtifactVersion != 3 {
		t.Errorf("result artifact = %v version %v, want artifact-1 version 3", got.ArtifactID, got.ArtifactVersion)
	}
	if got.SessionID == nil || *got.SessionID != "session-1" {
		t.Errorf("result session = %v, want session-1", got.SessionID)
	}
	if got.CostUsd == nil || *got.CostUsd != 0.25 || got.NumTurns == nil || *got.NumTurns != 4 {
		t.Errorf("result cost = %v turns = %v, want 0.25 and 4", got.CostUsd, got.NumTurns)
	}

	waitFor(t, "the workspace release", func() bool { return b.workspaces.wasReleased(taskID) })
}

func TestSupervisorWritesTheStartLineFirst(t *testing.T) {
	b := newBench(t, "done")
	taskID := b.server.QueueTask("Why is the sky blue?")
	b.start()
	b.waitForResult()

	var start struct {
		Type                string
		Protocol            int
		TaskID              string
		Question            string
		Earlier             []any
		CWD                 string `json:"cwd"`
		Links               map[string]string
		Deadline            time.Time
		TimeLimitMs         int
		PermissionTimeoutMs int
		ClaudePath          string
	}
	if err := json.Unmarshal([]byte(b.file("start-"+taskID+".json")), &start); err != nil {
		t.Fatalf("decode the start line: %v", err)
	}

	if start.Type != "start" || start.Protocol != 1 || start.TaskID != taskID || start.Question != "Why is the sky blue?" {
		t.Errorf("start line = %+v, want a protocol 1 start of %s asking the question", start, taskID)
	}
	if start.Earlier == nil || start.Links == nil {
		t.Errorf("start line earlier = %v links = %v, want both present", start.Earlier, start.Links)
	}
	if start.TimeLimitMs != 1800000 || start.PermissionTimeoutMs != 900000 {
		t.Errorf("start line limits = %d and %d, want 1800000 and 900000", start.TimeLimitMs, start.PermissionTimeoutMs)
	}
	if start.ClaudePath != "/tools/claude" {
		t.Errorf("start line claudePath = %q, want /tools/claude", start.ClaudePath)
	}
	if left := time.Until(start.Deadline); left < 29*time.Minute || left > 31*time.Minute {
		t.Errorf("start line deadline is %s away, want about 30 minutes", left)
	}

	var env map[string]string
	if err := json.Unmarshal([]byte(b.file("env-"+taskID+".json")), &env); err != nil {
		t.Fatalf("decode the environment: %v", err)
	}
	roots := b.stateRoots(taskID)
	want := map[string]string{
		"AGENTIC_STATE_DIR": roots.MailboxRoot(),
		"DASH_STATE_DIR":    roots.HooksRoot(),
		"DASH_TASK_ID":      taskID,
		"DASH_CLAUDE_PATH":  "/tools/claude",
		"DASH_TASK_SANDBOX": "host",
		"INHERITED":         "yes",
		"PATH":              "/tools/node" + string(os.PathListSeparator) + "/tools/git" + string(os.PathListSeparator) + "/usr/bin",
	}
	got := map[string]string{}
	for name := range want {
		got[name] = env[name]
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("runner environment differs (-want +got):\n%s", diff)
	}
	if filepath.Base(start.CWD) != filepath.Base(env["cwd"]) || !filepath.IsAbs(start.CWD) {
		t.Errorf("start cwd = %q, runner cwd = %q, want the same absolute folder", start.CWD, env["cwd"])
	}
}

func TestSupervisorSendsAnIncreasingSequenceOfUpdates(t *testing.T) {
	b := newBench(t, "permission")
	taskID := b.server.QueueTask("May I?")
	b.start()
	b.waitForResult()

	type update struct {
		State      string
		SessionID  string
		QuestionID string
		Seq        int
	}
	var got []update
	for _, message := range b.updates() {
		payload := message.Payload
		one := update{State: payload.State}
		if payload.SessionID != nil {
			one.SessionID = *payload.SessionID
		}
		if payload.QuestionID != nil {
			one.QuestionID = *payload.QuestionID
		}
		if payload.Seq != nil {
			one.Seq = *payload.Seq
		}
		if payload.TaskID != taskID {
			t.Errorf("update is for task %q, want %q", payload.TaskID, taskID)
		}
		got = append(got, one)
	}

	want := []update{
		{State: "running", SessionID: "session-1", Seq: 1},
		{State: "waiting-on-you", SessionID: "session-1", QuestionID: "question-1", Seq: 2},
		{State: "running", SessionID: "session-1", Seq: 3},
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("updates differ (-want +got):\n%s", diff)
	}
}

func TestSupervisorMapsRunnerEndingsToResults(t *testing.T) {
	cases := []struct {
		behaviour   string
		wantOutcome standards.TaskResultV1PayloadOutcome
		wantCode    string
		wantMessage string
	}{
		{"failed", standards.TaskResultV1PayloadOutcomeFailed, "plugin_error", "plugin broken-one failed to load"},
		{"failed-without-code", standards.TaskResultV1PayloadOutcomeFailed, "runner_error", "something odd"},
		{"timed-out", standards.TaskResultV1PayloadOutcomeFailed, "time_limit", ""},
		{"no-result", standards.TaskResultV1PayloadOutcomeFailed, "runner_error", "the runner fell over, api_key=[redacted]"},
	}
	for _, tc := range cases {
		t.Run(tc.behaviour, func(t *testing.T) {
			b := newBench(t, tc.behaviour)
			b.server.QueueTask("Will this work?")
			b.start()

			got := b.waitForResult().Payload
			if got.Outcome != tc.wantOutcome {
				t.Fatalf("outcome = %q, want %q", got.Outcome, tc.wantOutcome)
			}
			if got.Failure == nil || got.Failure.Code != tc.wantCode {
				t.Fatalf("failure = %+v, want code %q", got.Failure, tc.wantCode)
			}
			if !strings.Contains(got.Failure.Message, tc.wantMessage) {
				t.Errorf("failure message = %q, want it to contain %q", got.Failure.Message, tc.wantMessage)
			}
			if strings.Contains(got.Failure.Message, "hunter2") {
				t.Errorf("failure message = %q, want the secret masked", got.Failure.Message)
			}
		})
	}
}

func TestSupervisorRunsAtMostTwoTasks(t *testing.T) {
	b := newBench(t, "wait-for-cancel")
	ids := []string{b.server.QueueTask("one"), b.server.QueueTask("two"), b.server.QueueTask("three")}
	b.link.offerAll = ids
	b.start()

	waitFor(t, "two claims", func() bool { return len(b.link.claimed()) >= 2 })
	waitFor(t, "two runners", func() bool { return b.runner.started() >= 2 })
	time.Sleep(100 * time.Millisecond)

	if diff := cmp.Diff(ids[:2], b.link.claimed()); diff != "" {
		t.Errorf("claims differ while two tasks run (-want +got):\n%s", diff)
	}
	if started := b.runner.started(); started != 2 {
		t.Errorf("started %d runners, want 2", started)
	}
}

func TestSupervisorNeverStartsATaskItFailedToClaim(t *testing.T) {
	b := newBench(t, "done")
	refused := b.server.QueueTask("taken elsewhere")
	b.link.refuse = map[string]bool{refused: true}
	b.link.offerAll = []string{refused}
	b.start()

	waitFor(t, "a claim attempt", func() bool { return len(b.link.claimed()) > 0 })
	before := b.link.fetched()
	waitFor(t, "more polls", func() bool { return b.link.fetched() > before+3 })

	if started := b.runner.started(); started != 0 {
		t.Errorf("started %d runners for a task that was not claimed, want 0", started)
	}
	if results := b.server.TaskResults(); len(results) != 0 {
		t.Errorf("reported %d results for a task that was not claimed, want 0", len(results))
	}
}

func TestSupervisorRefusesATaskKindItDoesNotKnow(t *testing.T) {
	b := newBench(t, "done")
	b.link.kind = "build"
	b.server.QueueTask("build me a ticket")
	b.start()

	got := b.waitForResult().Payload
	if got.Outcome != standards.TaskResultV1PayloadOutcomeFailed || got.Failure == nil || got.Failure.Code != "unknown_kind" {
		t.Errorf("result = %q %+v, want failed unknown_kind", got.Outcome, got.Failure)
	}
	if started := b.runner.started(); started != 0 {
		t.Errorf("started %d runners for an unknown kind, want 0", started)
	}
}

func TestSupervisorStopsAskingWhenTasksAreNotPermitted(t *testing.T) {
	b := newBench(t, "done")
	b.server.RefuseTasks(true)
	b.server.QueueTask("anyone there?")
	b.start()

	waitFor(t, "the reason", func() bool { return b.supervisor.Reason(t.Context()) != "" })
	if got := b.supervisor.Reason(t.Context()); got != "Paired without the task permission" {
		t.Errorf("Reason() = %q, want %q", got, "Paired without the task permission")
	}

	asked := b.link.fetched()
	time.Sleep(100 * time.Millisecond)
	if again := b.link.fetched(); again != asked {
		t.Errorf("asked Dash for tasks %d more times after it refused, want 0", again-asked)
	}
}

func TestSupervisorCancelsATaskTheOwnerCancelled(t *testing.T) {
	b := newBench(t, "wait-for-cancel")
	taskID := b.server.QueueTask("never mind")
	b.start()

	b.file("start-" + taskID + ".json")
	b.server.RequestTaskCancel(taskID)

	var cancel struct{ Reason string }
	if err := json.Unmarshal([]byte(b.file("cancel-"+taskID+".json")), &cancel); err != nil {
		t.Fatalf("decode the cancel line: %v", err)
	}
	if cancel.Reason != "owner" {
		t.Errorf("cancel reason = %q, want owner", cancel.Reason)
	}
	if got := b.waitForResult().Payload.Outcome; got != standards.TaskResultV1PayloadOutcomeCancelled {
		t.Errorf("outcome = %q, want cancelled", got)
	}
}

func TestSupervisorStopsAndSaysNothingWhenTheLeaseIsLost(t *testing.T) {
	b := newBench(t, "wait-for-cancel")
	taskID := b.server.QueueTask("too slow")
	b.start()

	b.file("start-" + taskID + ".json")
	b.server.ExpireTaskLease(taskID)

	var cancel struct{ Reason string }
	if err := json.Unmarshal([]byte(b.file("cancel-"+taskID+".json")), &cancel); err != nil {
		t.Fatalf("decode the cancel line: %v", err)
	}
	if cancel.Reason != "lease_lost" {
		t.Errorf("cancel reason = %q, want lease_lost", cancel.Reason)
	}

	waitFor(t, "the workspace release", func() bool { return b.workspaces.wasReleased(taskID) })
	if results := b.server.TaskResults(); len(results) != 0 {
		t.Errorf("reported %d results after the lease was lost, want 0", len(results))
	}
}

func TestSupervisorReportsATaskThatRunsPastItsLimit(t *testing.T) {
	b := newBench(t, "wait-for-cancel")
	claimedAt := time.Now()
	b.supervisor.Clock = func() time.Time { return claimedAt }
	b.supervisor.TimeLimit = time.Hour
	b.supervisor.LimitGrace = time.Minute
	b.supervisor.CancelGrace = time.Minute
	var asked time.Duration
	timers := make(chan *time.Timer, 1)
	b.supervisor.LimitTimer = func(d time.Duration) *time.Timer {
		asked = d
		timer := time.NewTimer(d)
		timers <- timer
		return timer
	}
	taskID := b.server.QueueTask("forever")
	b.start()

	b.file("start-" + taskID + ".json")
	limit := <-timers
	if want := time.Hour + time.Minute; asked != want {
		t.Errorf("limit timer = %v, want the time limit and its grace, %v", asked, want)
	}
	limit.Reset(0)

	got := b.waitForResult().Payload
	if got.Outcome != standards.TaskResultV1PayloadOutcomeFailed || got.Failure == nil || got.Failure.Code != "time_limit" {
		t.Errorf("result = %q %+v, want failed time_limit", got.Outcome, got.Failure)
	}

	var cancel struct{ Reason string }
	if err := json.Unmarshal([]byte(b.file("cancel-"+taskID+".json")), &cancel); err != nil {
		t.Fatalf("decode the cancel line: %v", err)
	}
	if cancel.Reason != "shutdown" {
		t.Errorf("cancel reason = %q, want shutdown", cancel.Reason)
	}
}

func TestSupervisorStopsRunnersWhenItIsStoppedAndReportsNothing(t *testing.T) {
	b := newBench(t, "wait-for-cancel")
	taskID := b.server.QueueTask("interrupted")
	stop := b.start()

	b.file("start-" + taskID + ".json")
	stop()

	var cancel struct{ Reason string }
	if err := json.Unmarshal([]byte(b.file("cancel-"+taskID+".json")), &cancel); err != nil {
		t.Fatalf("decode the cancel line: %v", err)
	}
	if cancel.Reason != "shutdown" {
		t.Errorf("cancel reason = %q, want shutdown", cancel.Reason)
	}
	if results := b.server.TaskResults(); len(results) != 0 {
		t.Errorf("reported %d results while stopping, want 0", len(results))
	}
	if !b.workspaces.wasReleased(taskID) {
		t.Errorf("workspace of %s was not released", taskID)
	}
}

func TestSupervisorSendsTheWaitingStateAgainAfterAFailedUpdate(t *testing.T) {
	b := newBench(t, "waiting-for-cancel")
	b.link.waitingUpdateFailures = 1
	b.server.QueueTask("May I?")
	b.start()

	waitFor(t, "the waiting update to arrive again", func() bool {
		return slices.ContainsFunc(b.updates(), func(message standards.TaskUpdateV1) bool {
			return message.Payload.State == "waiting-on-you"
		})
	})

	type update struct {
		State      string
		QuestionID string
	}
	var got []update
	previous := 0
	for _, message := range b.updates() {
		payload := message.Payload
		if payload.Seq == nil {
			t.Fatalf("update %+v has no seq", payload)
		}
		if *payload.Seq <= previous {
			t.Errorf("update seq %d follows %d, want it to increase", *payload.Seq, previous)
		}
		previous = *payload.Seq

		one := update{State: payload.State}
		if payload.QuestionID != nil {
			one.QuestionID = *payload.QuestionID
		}
		got = append(got, one)
	}

	want := []update{
		{State: "running"},
		{State: "waiting-on-you", QuestionID: "question-1"},
	}
	if len(got) < len(want) {
		t.Fatalf("updates = %+v, want a running update then waiting-on-you for question-1", got)
	}
	if diff := cmp.Diff(want, got[:len(want)]); diff != "" {
		t.Errorf("updates differ (-want +got):\n%s", diff)
	}
	if previous <= len(want) {
		t.Errorf("last update seq = %d, want it above %d, as the retry takes a new seq", previous, len(want))
	}
}

func TestSupervisorReportsTasksItCannotStart(t *testing.T) {
	cases := []struct {
		name     string
		prepare  func(b *bench)
		wantCode string
	}{
		{
			name: "the toolchain is missing",
			prepare: func(b *bench) {
				b.supervisor.Env = failingEnv{err: errors.New("node is not installed")}
			},
			wantCode: "toolchain_missing",
		},
		{
			name: "there is no clone of the repository",
			prepare: func(b *bench) {
				b.supervisor.Workspaces = failingWorkspaces{err: tasks.ErrNoClone}
			},
			wantCode: "no_clone",
		},
		{
			name: "the folder cannot be made",
			prepare: func(b *bench) {
				b.supervisor.Workspaces = failingWorkspaces{err: errors.New("the disk is full")}
			},
			wantCode: "runner_error",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBench(t, "done")
			tc.prepare(b)
			b.server.QueueTask("Can you start?")
			b.start()

			got := b.waitForResult().Payload
			if got.Outcome != standards.TaskResultV1PayloadOutcomeFailed || got.Failure == nil || got.Failure.Code != tc.wantCode {
				t.Errorf("result = %q %+v, want failed %s", got.Outcome, got.Failure, tc.wantCode)
			}
			if started := b.runner.started(); started != 0 {
				t.Errorf("started %d runners, want 0", started)
			}
		})
	}
}

func TestSupervisorDeliversAResultAfterTransientFailures(t *testing.T) {
	b := newBench(t, "done")
	b.link.resultFailures = 2
	b.server.QueueTask("Is Dash there?")
	b.start()

	got := b.waitForResult().Payload
	if got.Outcome != standards.TaskResultV1PayloadOutcomeDone {
		t.Errorf("outcome = %q, want done", got.Outcome)
	}
	time.Sleep(100 * time.Millisecond)
	if results := b.server.TaskResults(); len(results) != 1 {
		t.Errorf("Dash received %d results, want 1", len(results))
	}
}

func TestSupervisorKeepsTheLeaseWhenAnUpdateKeepsFailing(t *testing.T) {
	b := newBench(t, "waiting-for-cancel")
	b.link.waitingUpdateFailures = math.MaxInt
	taskID := b.server.QueueTask("May I?")
	b.start()

	b.file("start-" + taskID + ".json")
	waitFor(t, "the lease to be renewed again and again", func() bool { return b.link.renewed() >= 3 })

	if _, err := os.Stat(filepath.Join(b.out, "cancel-"+taskID+".json")); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the runner was told to stop (stat error %v), want it left running with its lease", err)
	}
	if results := b.server.TaskResults(); len(results) != 0 {
		t.Errorf("reported %d results, want 0 while the task runs", len(results))
	}
}

func TestSupervisorTimesTheLimitFromTheClaim(t *testing.T) {
	b := newBench(t, "wait-for-cancel")
	b.workspaces.prepareDelay = 2 * time.Second
	b.supervisor.TimeLimit = 2 * time.Second
	b.supervisor.LimitGrace = time.Second
	b.server.QueueTask("slow to start")
	b.start()

	got := b.waitForResult().Payload
	if got.Failure == nil || got.Failure.Code != "time_limit" {
		t.Fatalf("result = %q %+v, want failed time_limit", got.Outcome, got.Failure)
	}
	if took, most := got.EndedAt.Sub(got.StartedAt), 4*time.Second; took >= most {
		t.Errorf("the task ended %s after its claim, want under %s as the limit counts from the claim", took, most)
	}
}

func TestSupervisorSaysWhenAWorkspaceCannotBeRemoved(t *testing.T) {
	b := newBench(t, "done")
	b.workspaces.releaseErr = errors.New("the folder is in use")
	taskID := b.server.QueueTask("Why is the sky blue?")
	b.start()
	b.waitForResult()

	want := "task " + taskID + ": the folder is in use"
	waitFor(t, "the release failure to be said", func() bool { return strings.Contains(b.output.String(), want) })
}

func TestSupervisorRenewsTheLeaseWhileTheWorkspaceIsPrepared(t *testing.T) {
	b := newBench(t, "done")
	b.workspaces.prepareDelay = time.Hour
	b.server.QueueTask("slow to prepare")
	b.start()

	waitFor(t, "renewals during preparation", func() bool { return b.link.renewed() >= 2 })
	if got := b.runner.started(); got != 0 {
		t.Errorf("runner started %d times before the renewals, want 0", got)
	}
}

func TestSupervisorStartsNoRunnerWhenTheLeaseIsLostDuringPreparation(t *testing.T) {
	b := newBench(t, "done")
	b.workspaces.prepareDelay = time.Hour
	taskID := b.server.QueueTask("too slow to prepare")
	b.start()

	waitFor(t, "the preparation", func() bool { return b.workspaces.preparations() > 0 })
	b.server.ExpireTaskLease(taskID)
	waitFor(t, "the preparation to be abandoned", func() bool { return strings.Contains(b.output.String(), "nothing reported") })

	if got := b.runner.started(); got != 0 {
		t.Errorf("runner started %d times, want 0", got)
	}
	if results := b.server.TaskResults(); len(results) != 0 {
		t.Errorf("reported %d results after the lease was lost, want 0", len(results))
	}
}

func TestSupervisorReleasesTheWorkspaceWhenTheLeaseIsLostBeforeTheRunnerStarts(t *testing.T) {
	b := newBench(t, "done")
	b.runner.commandDelay = time.Hour
	taskID := b.server.QueueTask("too slow to start")
	b.start()

	waitFor(t, "the preparation", func() bool { return b.workspaces.preparations() > 0 })
	b.server.ExpireTaskLease(taskID)

	waitFor(t, "the workspace release", func() bool { return b.workspaces.wasReleased(taskID) })
	if results := b.server.TaskResults(); len(results) != 0 {
		t.Errorf("reported %d results after the lease was lost, want 0", len(results))
	}
}

func TestSupervisorStaysSilentWhenStoppedDuringPreparation(t *testing.T) {
	cases := []struct {
		name       string
		leaseEvery time.Duration
	}{
		{name: "renewals running", leaseEvery: 0},
		{name: "no renewal pending", leaseEvery: time.Hour},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBench(t, "done")
			b.workspaces.prepareDelay = time.Hour
			if tc.leaseEvery != 0 {
				b.supervisor.LeaseEvery = tc.leaseEvery
			}
			b.server.QueueTask("interrupted while preparing")
			stop := b.start()

			waitFor(t, "the preparation", func() bool { return b.workspaces.preparations() > 0 })
			stop()

			if got := b.runner.started(); got != 0 {
				t.Errorf("runner started %d times, want 0", got)
			}
			if results := b.server.TaskResults(); len(results) != 0 {
				t.Errorf("reported %d results while stopping, want 0", len(results))
			}
			want := "stopped before the runner started, nothing reported"
			if got := b.output.String(); !strings.Contains(got, want) {
				t.Errorf("output = %q, want it to contain %q", got, want)
			}
		})
	}
}

func TestSupervisorSaysWhyItStoppedWithAResultUnreported(t *testing.T) {
	b := newBench(t, "done")
	b.link.resultFailures = math.MaxInt
	b.supervisor.ResultRetry = time.Hour
	taskID := b.server.QueueTask("Is Dash there?")
	stop := b.start()

	waitFor(t, "the first failed report", func() bool {
		b.link.mu.Lock()
		defer b.link.mu.Unlock()
		return b.link.resultFailures < math.MaxInt
	})
	stop()

	got := b.output.String()
	want := "task " + taskID + ": stopping, result not reported: the link to Dash is out of reach"
	if !strings.Contains(got, want) {
		t.Errorf("output = %q, want it to contain %q", got, want)
	}
}

func TestSupervisorReportsCancelledWhenTheOwnerCancelsDuringPreparation(t *testing.T) {
	b := newBench(t, "done")
	b.workspaces.prepareDelay = time.Hour
	taskID := b.server.QueueTask("never mind")
	b.start()

	waitFor(t, "the preparation", func() bool { return b.workspaces.preparations() > 0 })
	b.server.RequestTaskCancel(taskID)

	got := b.waitForResult().Payload
	if got.Outcome != standards.TaskResultV1PayloadOutcomeCancelled || got.Failure != nil {
		t.Errorf("result = %q %+v, want cancelled with no failure", got.Outcome, got.Failure)
	}
	if got := b.runner.started(); got != 0 {
		t.Errorf("runner started %d times, want 0", got)
	}
}

func TestSupervisorReportsATaskWhosePreparationRunsPastItsLimit(t *testing.T) {
	b := newBench(t, "done")
	b.workspaces.prepareDelay = time.Hour
	b.supervisor.TimeLimit = 20 * time.Millisecond
	b.supervisor.LimitGrace = 10 * time.Millisecond
	b.server.QueueTask("never finishes preparing")
	stop := b.start()

	got := b.waitForResult().Payload
	stop()
	if results := b.results(); len(results) != 1 {
		t.Fatalf("got %d results, want 1", len(results))
	}
	if got.Failure == nil || got.Failure.Code != "time_limit" || got.Outcome != standards.TaskResultV1PayloadOutcomeFailed {
		t.Fatalf("result = %q %+v, want failed time_limit", got.Outcome, got.Failure)
	}
	if got := b.runner.started(); got != 0 {
		t.Errorf("runner started %d times, want 0", got)
	}
	want := "stopping the preparation (time_limit)"
	if got := b.output.String(); !strings.Contains(got, want) {
		t.Errorf("output = %q, want it to contain %q", got, want)
	}
}

// holdsOnceMade makes a task's folder, then holds the preparation until its
// context ends, so the time limit can only fire after the folder exists. It
// makes the folder with TempWorkspaces.Prepare directly, because
// watchedWorkspaces.Prepare gives up once the context ends.
type holdsOnceMade struct {
	*watchedWorkspaces
}

func (w holdsOnceMade) Prepare(ctx context.Context, task standards.TaskAssignedV1) (string, error) {
	dir, err := w.TempWorkspaces.Prepare(ctx, task)
	if err != nil {
		return "", err
	}
	<-ctx.Done()
	return dir, nil
}

func TestSupervisorReleasesTheWorkspaceWhenTheLimitFiresAfterItIsPrepared(t *testing.T) {
	b := newBench(t, "done")
	b.supervisor.Workspaces = holdsOnceMade{b.workspaces}
	b.runner.commandDelay = time.Hour
	b.supervisor.TimeLimit = 20 * time.Millisecond
	b.supervisor.LimitGrace = 10 * time.Millisecond
	taskID := b.server.QueueTask("limit fires after the folder exists")
	stop := b.start()

	got := b.waitForResult().Payload
	stop()
	if results := b.results(); len(results) != 1 {
		t.Fatalf("got %d results, want 1", len(results))
	}
	if got.Failure == nil || got.Failure.Code != "time_limit" || got.Outcome != standards.TaskResultV1PayloadOutcomeFailed {
		t.Fatalf("result = %q %+v, want failed time_limit", got.Outcome, got.Failure)
	}
	if got := b.runner.started(); got != 0 {
		t.Errorf("runner started %d times, want 0", got)
	}
	if !b.workspaces.wasReleased(taskID) {
		t.Errorf("workspace for task %s was not released", taskID)
	}
	left, err := os.ReadDir(b.workspaces.Root)
	if err != nil {
		t.Fatalf("os.ReadDir(%q) failed: %v", b.workspaces.Root, err)
	}
	if len(left) != 0 {
		t.Errorf("%d folders left in the workspace root, want 0", len(left))
	}
}

// passesTheDeadline makes a task's folder, moves the Supervisor's clock past
// the task's deadline and answers at once, so the real timer has not fired.
type passesTheDeadline struct {
	*watchedWorkspaces

	clock *atomic.Int64
	by    time.Duration
}

func (w passesTheDeadline) Prepare(ctx context.Context, task standards.TaskAssignedV1) (string, error) {
	dir, err := w.TempWorkspaces.Prepare(ctx, task)
	if err != nil {
		return "", err
	}
	w.clock.Add(int64(w.by))
	return dir, nil
}

func TestSupervisorReportsTheTimeLimitWhenItPassesAsPreparationFinishes(t *testing.T) {
	b := newBench(t, "done")
	var clock atomic.Int64
	clock.Store(time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC).UnixNano())
	b.supervisor.Clock = func() time.Time { return time.Unix(0, clock.Load()).UTC() }
	b.supervisor.TimeLimit = time.Minute
	b.supervisor.LimitGrace = time.Minute
	b.supervisor.Workspaces = passesTheDeadline{watchedWorkspaces: b.workspaces, clock: &clock, by: time.Hour}
	taskID := b.server.QueueTask("the deadline passes as the folder is ready")
	stop := b.start()

	got := b.waitForResult().Payload
	stop()
	if results := b.results(); len(results) != 1 {
		t.Fatalf("got %d results, want 1", len(results))
	}
	if got.Failure == nil || got.Failure.Code != "time_limit" || got.Outcome != standards.TaskResultV1PayloadOutcomeFailed {
		t.Fatalf("result = %q %+v, want failed time_limit", got.Outcome, got.Failure)
	}
	if got := b.runner.started(); got != 0 {
		t.Errorf("runner started %d times, want 0", got)
	}
	if !b.workspaces.wasReleased(taskID) {
		t.Errorf("workspace for task %s was not released", taskID)
	}
	left, err := os.ReadDir(b.workspaces.Root)
	if err != nil {
		t.Fatalf("os.ReadDir(%q) failed: %v", b.workspaces.Root, err)
	}
	if len(left) != 0 {
		t.Errorf("%d folders left in the workspace root, want 0", len(left))
	}
}

func TestSupervisorReportsAFinishedTaskWhenItIsStoppedBeforeTheReport(t *testing.T) {
	b := newBench(t, "done")
	var held atomic.Bool
	b.link.beforeResult = func() {
		held.Store(true)
		<-b.stopped
	}
	b.server.QueueTask("Is Dash there?")
	stop := b.start()

	waitFor(t, "the report to be held", held.Load)
	stop()

	results := b.results()
	if len(results) != 1 || results[0].Payload.Outcome != standards.TaskResultV1PayloadOutcomeDone {
		t.Errorf("results = %+v, want one done result", results)
	}
}
