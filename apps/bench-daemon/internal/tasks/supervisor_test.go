package tasks_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"math"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	testKey     = "bench-key"
	testBenchID = "bench-1"
)

func TestMain(m *testing.M) {
	if os.Getenv(helperVariable) == "1" {
		os.Exit(runHelper(os.Args[1]))
	}
	os.Exit(m.Run())
}

// dashLink is the Supervisor's Link over the real Dash client.
type dashLink struct {
	client *dash.Client
}

func (l dashLink) FetchTasks(ctx context.Context) (dash.TaskOffers, error) {
	return l.client.FetchTasks(ctx, testBenchID, testKey)
}

func (l dashLink) ClaimTask(ctx context.Context, taskID string) (standards.TaskAssignedV1, error) {
	return l.client.ClaimTask(ctx, testBenchID, testKey, taskID)
}

func (l dashLink) RenewTaskLease(ctx context.Context, taskID, claimID string) (dash.TaskLease, error) {
	return l.client.RenewTaskLease(ctx, testBenchID, testKey, taskID, claimID)
}

func (l dashLink) ReportTaskUpdate(ctx context.Context, message standards.TaskUpdateV1) (dash.TaskLease, error) {
	return l.client.ReportTaskUpdate(ctx, testBenchID, testKey, message)
}

func (l dashLink) ReportTaskResult(ctx context.Context, message standards.TaskResultV1) error {
	return l.client.ReportTaskResult(ctx, testBenchID, testKey, message)
}

// spyLink watches the calls to Dash, and can offer more than Dash does or
// change what a claim answers.
type spyLink struct {
	tasks.Link

	mu       sync.Mutex
	fetches  int
	claims   []string
	offerAll []string
	refuse   map[string]bool
	kind     string
	earlier  []standards.TaskAssignedV1PayloadEarlierElem

	waitingUpdateFailures int
	resultFailures        int
	renewals              int
}

func (l *spyLink) ReportTaskUpdate(ctx context.Context, message standards.TaskUpdateV1) (dash.TaskLease, error) {
	l.mu.Lock()
	fail := l.waitingUpdateFailures > 0 && message.Payload.State == "waiting-on-you"
	if fail {
		l.waitingUpdateFailures--
	}
	l.mu.Unlock()

	if fail {
		return dash.TaskLease{}, errors.New("Dash is out of reach")
	}
	return l.Link.ReportTaskUpdate(ctx, message)
}

func (l *spyLink) ReportTaskResult(ctx context.Context, message standards.TaskResultV1) error {
	l.mu.Lock()
	fail := l.resultFailures > 0
	if fail {
		l.resultFailures--
	}
	l.mu.Unlock()

	if fail {
		return errors.New("Dash is out of reach")
	}
	return l.Link.ReportTaskResult(ctx, message)
}

func (l *spyLink) RenewTaskLease(ctx context.Context, taskID, claimID string) (dash.TaskLease, error) {
	l.mu.Lock()
	l.renewals++
	l.mu.Unlock()
	return l.Link.RenewTaskLease(ctx, taskID, claimID)
}

func (l *spyLink) renewed() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.renewals
}

func (l *spyLink) FetchTasks(ctx context.Context) (dash.TaskOffers, error) {
	l.mu.Lock()
	l.fetches++
	offerAll := l.offerAll
	l.mu.Unlock()

	if offerAll == nil {
		return l.Link.FetchTasks(ctx)
	}
	var offers dash.TaskOffers
	for _, id := range offerAll {
		offers.Offers = append(offers.Offers, dash.TaskOffer{TaskID: id})
	}
	return offers, nil
}

func (l *spyLink) ClaimTask(ctx context.Context, taskID string) (standards.TaskAssignedV1, error) {
	l.mu.Lock()
	l.claims = append(l.claims, taskID)
	refused := l.refuse[taskID]
	kind := l.kind
	earlier := l.earlier
	l.mu.Unlock()

	if refused {
		return standards.TaskAssignedV1{}, dash.ErrTaskNotClaimable
	}
	assigned, err := l.Link.ClaimTask(ctx, taskID)
	if kind != "" {
		assigned.Payload.Kind = kind
	}
	if earlier != nil {
		assigned.Payload.Earlier = earlier
	}
	return assigned, err
}

func (l *spyLink) claimed() []string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return slices.Clone(l.claims)
}

func (l *spyLink) fetched() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.fetches
}

type helperRunner struct {
	behaviour    string
	commandDelay time.Duration

	mu    sync.Mutex
	calls int
}

func (r *helperRunner) Command(ctx context.Context) (string, string, error) {
	if !sleepFor(ctx, r.commandDelay) {
		return "", "", ctx.Err()
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	r.calls++
	return os.Args[0], r.behaviour, nil
}

func (r *helperRunner) started() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.calls
}

type staticEnv struct{ environment tasks.Environment }

func (e staticEnv) Environment(context.Context) (tasks.Environment, error) {
	return e.environment, nil
}

type failingEnv struct{ err error }

func (e failingEnv) Environment(context.Context) (tasks.Environment, error) {
	return tasks.Environment{}, e.err
}

type failingWorkspaces struct{ err error }

func (w failingWorkspaces) Prepare(context.Context, standards.TaskAssignedV1) (string, error) {
	return "", w.err
}

func (failingWorkspaces) Release(string) error { return nil }

type syncBuffer struct {
	mu      sync.Mutex
	content bytes.Buffer
}

func (b *syncBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.content.Write(p)
}

func (b *syncBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.content.String()
}

type watchedWorkspaces struct {
	*tasks.TempWorkspaces

	prepareDelay time.Duration
	releaseErr   error

	mu       sync.Mutex
	released []string
}

func (w *watchedWorkspaces) Prepare(ctx context.Context, task standards.TaskAssignedV1) (string, error) {
	if !sleepFor(ctx, w.prepareDelay) {
		return "", ctx.Err()
	}
	return w.TempWorkspaces.Prepare(ctx, task)
}

func (w *watchedWorkspaces) Release(taskID string) error {
	err := w.TempWorkspaces.Release(taskID)
	w.mu.Lock()
	defer w.mu.Unlock()
	w.released = append(w.released, taskID)
	return errors.Join(err, w.releaseErr)
}

func sleepFor(ctx context.Context, d time.Duration) bool {
	select {
	case <-ctx.Done():
		return false
	case <-time.After(d):
		return true
	}
}

func (w *watchedWorkspaces) wasReleased(taskID string) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	return slices.Contains(w.released, taskID)
}

// bench is a Supervisor wired to a fake Dash and the fake runner.
type bench struct {
	t          *testing.T
	server     *dashtest.Server
	link       *spyLink
	runner     *helperRunner
	workspaces *watchedWorkspaces
	out        string
	output     *syncBuffer
	supervisor *tasks.Supervisor
}

func newBench(t *testing.T, behaviour string) *bench {
	t.Helper()

	server := dashtest.New(t, dashtest.Options{APIKey: testKey, BenchID: testBenchID})
	client, err := dash.New(server.URL, nil)
	if err != nil {
		t.Fatal(err)
	}

	b := &bench{
		t:          t,
		server:     server,
		link:       &spyLink{Link: dashLink{client: client}},
		runner:     &helperRunner{behaviour: behaviour},
		workspaces: &watchedWorkspaces{TempWorkspaces: &tasks.TempWorkspaces{Root: t.TempDir()}},
		out:        t.TempDir(),
		output:     &syncBuffer{},
	}
	b.supervisor = &tasks.Supervisor{
		Link:       b.link,
		Runner:     b.runner,
		Workspaces: b.workspaces,
		Out:        b.output,
		Env: staticEnv{tasks.Environment{
			ClaudePath:      "/tools/claude",
			ToolDirs:        []string{"/tools/node", "/tools/git"},
			AgenticStateDir: "/state/agentic",
			DashStateDir:    "/state/dash",
		}},
		Environ: func() []string {
			return append(os.Environ(), helperVariable+"=1", outputVariable+"="+b.out, "INHERITED=yes", "PATH=/usr/bin")
		},
		PollEvery:      5 * time.Millisecond,
		LeaseEvery:     10 * time.Millisecond,
		CancelGrace:    50 * time.Millisecond,
		ResultRetry:    5 * time.Millisecond,
		RefusedPoll:    time.Hour,
		LimitGrace:     time.Hour,
		TimeLimit:      0,
		PermissionWait: 0,
	}
	return b
}

// start runs the Supervisor until the test ends, and answers a function that
// stops it and waits for it.
func (b *bench) start() (stop func()) {
	b.t.Helper()

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		b.supervisor.Run(ctx)
	}()

	stop = func() {
		cancel()
		<-done
	}
	b.t.Cleanup(stop)
	return stop
}

func (b *bench) results() []standards.TaskResultV1 {
	b.t.Helper()
	return decodeAll[standards.TaskResultV1](b.t, b.server.TaskResults())
}

func (b *bench) updates() []standards.TaskUpdateV1 {
	b.t.Helper()
	return decodeAll[standards.TaskUpdateV1](b.t, b.server.TaskUpdates())
}

func (b *bench) waitForResult() standards.TaskResultV1 {
	b.t.Helper()

	waitFor(b.t, "a task result", func() bool { return len(b.server.TaskResults()) > 0 })
	return b.results()[0]
}

func (b *bench) file(name string) string {
	b.t.Helper()

	var content []byte
	waitFor(b.t, name, func() bool {
		var err error
		content, err = os.ReadFile(filepath.Join(b.out, name))
		return err == nil && len(content) > 0
	})
	return string(content)
}

func decodeAll[Message any](t *testing.T, raw []json.RawMessage) []Message {
	t.Helper()

	var messages []Message
	for _, one := range raw {
		var message Message
		if err := json.Unmarshal(one, &message); err != nil {
			t.Fatalf("decode %s: %v", one, err)
		}
		messages = append(messages, message)
	}
	return messages
}

func waitFor(t *testing.T, what string, condition func() bool) {
	t.Helper()

	deadline := time.Now().Add(15 * time.Second)
	for !condition() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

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
	want := map[string]string{
		"AGENTIC_STATE_DIR": "/state/agentic",
		"DASH_STATE_DIR":    "/state/dash",
		"DASH_TASK_ID":      taskID,
		"DASH_CLAUDE_PATH":  "/tools/claude",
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

	waitFor(t, "the reason", func() bool { return b.supervisor.Reason() != "" })
	if got := b.supervisor.Reason(); got != "Paired without the task permission" {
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
	b.supervisor.TimeLimit = 20 * time.Millisecond
	b.supervisor.LimitGrace = 10 * time.Millisecond
	taskID := b.server.QueueTask("forever")
	b.start()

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

	waitFor(t, "the claim", func() bool { return len(b.link.claimed()) > 0 })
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

	waitFor(t, "the claim", func() bool { return len(b.link.claimed()) > 0 })
	b.server.ExpireTaskLease(taskID)

	waitFor(t, "the workspace release", func() bool { return b.workspaces.wasReleased(taskID) })
	if results := b.server.TaskResults(); len(results) != 0 {
		t.Errorf("reported %d results after the lease was lost, want 0", len(results))
	}
}

func TestSupervisorStartsNoRunnerWhenItIsStoppedDuringPreparation(t *testing.T) {
	b := newBench(t, "done")
	b.workspaces.prepareDelay = time.Hour
	b.server.QueueTask("interrupted while preparing")
	stop := b.start()

	waitFor(t, "the claim", func() bool { return len(b.link.claimed()) > 0 })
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
}

func TestSupervisorStaysSilentWhenPreparationEndsWithTheStopBeforeTheLoopSeesIt(t *testing.T) {
	b := newBench(t, "done")
	b.workspaces.prepareDelay = time.Hour
	b.supervisor.LeaseEvery = time.Hour
	b.server.QueueTask("interrupted while preparing")
	stop := b.start()

	waitFor(t, "the claim", func() bool { return len(b.link.claimed()) > 0 })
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
	want := "task " + taskID + ": stopping, result not reported: Dash is out of reach"
	if !strings.Contains(got, want) {
		t.Errorf("output = %q, want it to contain %q", got, want)
	}
}

func TestSupervisorReportsCancelledWhenTheOwnerCancelsDuringPreparation(t *testing.T) {
	b := newBench(t, "done")
	b.workspaces.prepareDelay = time.Hour
	taskID := b.server.QueueTask("never mind")
	b.start()

	waitFor(t, "the claim", func() bool { return len(b.link.claimed()) > 0 })
	b.server.RequestTaskCancel(taskID)

	got := b.waitForResult().Payload
	if got.Outcome != standards.TaskResultV1PayloadOutcomeCancelled || got.Failure != nil {
		t.Errorf("result = %q %+v, want cancelled with no failure", got.Outcome, got.Failure)
	}
	if got := b.runner.started(); got != 0 {
		t.Errorf("runner started %d times, want 0", got)
	}
}
