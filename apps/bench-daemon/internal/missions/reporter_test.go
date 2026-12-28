package missions_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/activity"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/missions"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const benchKey = "bench-key-for-tests"

type syncBuffer struct {
	mu     sync.Mutex
	buffer bytes.Buffer
}

func (b *syncBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buffer.Write(p)
}

func (b *syncBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buffer.String()
}

func epicStatus(t *testing.T, extra string) string {
	t.Helper()

	return fixtureStatus(t, "epic-snapshot", extra)
}

func fixtureStatus(t *testing.T, name, extra string) string {
	t.Helper()

	raw, err := os.ReadFile("../../../../packages/standards/fixtures/mission.status.v1/valid/" + name + ".json")
	if err != nil {
		t.Fatal(err)
	}
	var fixture struct {
		Payload struct {
			Status map[string]any `json:"status"`
		} `json:"payload"`
	}
	if err := json.Unmarshal(raw, &fixture); err != nil {
		t.Fatal(err)
	}
	if extra != "" {
		var added map[string]any
		if err := json.Unmarshal([]byte(extra), &added); err != nil {
			t.Fatal(err)
		}
		for name, value := range added {
			fixture.Payload.Status[name] = value
		}
	}
	encoded, err := json.Marshal(fixture.Payload.Status)
	if err != nil {
		t.Fatal(err)
	}
	return string(encoded)
}

type bench struct {
	t        *testing.T
	programs string
	cwd      string
	records  string
	ranFile  string
	server   *dashtest.Server
	sessions *activity.Tracker
	holding  *mailbox.Holding
	out      *syncBuffer
}

func newBench(t *testing.T) *bench {
	t.Helper()

	dir := t.TempDir()
	b := &bench{
		t:        t,
		programs: filepath.Join(dir, "programs"),
		cwd:      filepath.Join(dir, "checkout"),
		records:  filepath.Join(dir, "missions"),
		ranFile:  filepath.Join(dir, "ran.log"),
		server:   dashtest.New(t, dashtest.Options{APIKey: benchKey, BenchID: "bench-7"}),
		sessions: &activity.Tracker{},
		holding:  &mailbox.Holding{},
		out:      &syncBuffer{},
	}
	for _, path := range []string{b.programs, b.cwd, b.records} {
		if err := os.MkdirAll(path, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	b.holding.Set(true)
	return b
}

func (b *bench) installFlightRules(body string) {
	b.t.Helper()

	script := fmt.Sprintf("#!/bin/sh\necho \"$PWD|$*\" >> %q\n%s\n", b.ranFile, body)
	if err := os.WriteFile(filepath.Join(b.programs, "flight-rules"), []byte(script), 0o755); err != nil {
		b.t.Fatal(err)
	}
}

func (b *bench) printing(status string, exit int) {
	b.t.Helper()

	statusFile := filepath.Join(b.programs, "status.json")
	if err := os.WriteFile(statusFile, []byte(status), 0o644); err != nil {
		b.t.Fatal(err)
	}
	b.installFlightRules(fmt.Sprintf("cat %q\necho 'tracker said no' >&2\nexit %d", statusFile, exit))
}

func (b *bench) record(session, id string, repository string) {
	b.t.Helper()

	record := map[string]string{
		"sessionId": session, "harness": "claude-code", "kind": "epic", "id": id,
		"cwd": b.cwd, "startedAt": "2026-12-05T10:00:00.000Z",
	}
	if repository != "" {
		record["repository"] = repository
	}
	encoded, err := json.Marshal(record)
	if err != nil {
		b.t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(b.records, session+".json"), encoded, 0o600); err != nil {
		b.t.Fatal(err)
	}
}

func (b *bench) working(session string) {
	b.t.Helper()

	beat := fmt.Sprintf(`{"emittedAt":%q,"payload":{"sessionId":%q,"harness":"claude-code","status":"working"}}`, time.Now().UTC().Format(time.RFC3339), session)
	b.sessions.Observe([]json.RawMessage{json.RawMessage(beat)})
}

func (b *bench) reporter(t *testing.T) *missions.Reporter {
	t.Helper()

	client, err := dash.New(b.server.URL, http.DefaultClient)
	if err != nil {
		t.Fatal(err)
	}
	return &missions.Reporter{
		Runner:   harness.ExecRunner{Path: "/nonexistent", Dirs: []string{b.programs, "/usr/bin", "/bin"}},
		Records:  b.records,
		Sessions: b.sessions,
		Holding:  b.holding,
		Send: func(ctx context.Context, message standards.MissionStatusV1) error {
			return client.ReportMission(ctx, "bench-7", benchKey, message)
		},
		Out:      b.out,
		Timeout:  5 * time.Second,
		Interval: time.Hour,
		Tick:     2 * time.Millisecond,
	}
}

func (b *bench) run(reporter *missions.Reporter) (stop func()) {
	b.t.Helper()

	ctx, cancel := context.WithCancel(b.t.Context())
	done := make(chan struct{})
	go func() {
		reporter.Run(ctx)
		close(done)
	}()

	var once sync.Once
	stop = func() {
		once.Do(func() {
			cancel()
			<-done
		})
	}
	b.t.Cleanup(stop)
	return stop
}

// countPasses makes every pass of the reporter due to run, and returns a
// channel closed when the reporter starts its nth pass, which it can do only
// once the pass before has finished, whether or not that pass's command
// started in time. A pass starts by asking the tracker whether the record's
// session is at work, once for the one record. The reporter's clock moves a
// day on every read, not once per pass, so every pass is due.
func (b *bench) countPasses(reporter *missions.Reporter, n int) <-chan struct{} {
	reached := make(chan struct{})
	var mu sync.Mutex
	started := 0

	b.sessions.Now = func() time.Time {
		mu.Lock()
		defer mu.Unlock()
		started++
		if started == n {
			close(reached)
		}
		return time.Now()
	}
	clock := time.Now()
	reporter.Interval = time.Hour
	reporter.Now = func() time.Time {
		mu.Lock()
		defer mu.Unlock()
		clock = clock.Add(24 * time.Hour)
		return clock
	}
	return reached
}

func (b *bench) runs() []string {
	raw, err := os.ReadFile(b.ranFile)
	if err != nil {
		return nil
	}
	var runs []string
	for line := range strings.Lines(string(raw)) {
		if run, complete := strings.CutSuffix(line, "\n"); complete {
			runs = append(runs, run)
		}
	}
	return runs
}

func waitFor(t *testing.T, what string, done func() bool) {
	t.Helper()

	deadline := time.Now().Add(10 * time.Second)
	for !done() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(2 * time.Millisecond)
	}
}

func settle() { time.Sleep(150 * time.Millisecond) }

func TestReporterSendsTheSnapshotAsAMissionStatusMessage(t *testing.T) {
	b := newBench(t)
	b.printing(epicStatus(t, `{"somethingNew":{"nested":true}}`), 0)
	b.record("s1", "352", "example/widgets")
	b.working("s1")
	stop := b.run(b.reporter(t))

	waitFor(t, "the report", func() bool { return len(b.server.MissionReports()) == 1 })
	stop()

	report := b.server.MissionReports()[0]
	if report.Kind != "mission.status" || report.SchemaVersion != standards.MissionStatusV1Version {
		t.Errorf("message = %s %s, want mission.status %s", report.Kind, report.SchemaVersion, standards.MissionStatusV1Version)
	}
	if report.EmittedAt.Location() != time.UTC {
		t.Errorf("EmittedAt is in %v, want UTC", report.EmittedAt.Location())
	}
	if report.Payload.SessionID != "s1" || report.Payload.Harness != "claude-code" ||
		report.Payload.Scope.ID != "352" || report.Payload.Scope.Kind != "epic" ||
		report.Payload.Repository == nil || *report.Payload.Repository != "example/widgets" {
		t.Errorf("payload = %+v, want the record's session, harness, repository and scope", report.Payload)
	}
	if report.Payload.Status.Counts.Done != 3 || report.Payload.Status.V != 1 {
		t.Errorf("status = %+v, want the snapshot the program printed", report.Payload.Status)
	}
	if diff := cmp.Diff([]string{"bench-7"}, b.server.MissionReporters()); diff != "" {
		t.Errorf("reporters (-want +got):\n%s", diff)
	}
	resolved, err := filepath.EvalSymlinks(b.cwd)
	if err != nil {
		t.Fatal(err)
	}
	if diff := cmp.Diff([]string{resolved + "|mission status epic 352"}, b.runs()); diff != "" {
		t.Errorf("runs (-want +got):\n%s", diff)
	}
	if b.out.String() != "" {
		t.Errorf("logged %q, want nothing for a clean report", b.out.String())
	}
}

func TestReporterSendsASnapshotWithAnActionThisVersionDoesNotList(t *testing.T) {
	b := newBench(t)
	b.printing(fixtureStatus(t, "unknown-action", ""), 0)
	b.record("s1", "352", "example/widgets")
	b.working("s1")
	stop := b.run(b.reporter(t))

	waitFor(t, "the report", func() bool { return len(b.server.MissionReports()) == 1 })
	stop()

	status := b.server.MissionReports()[0].Payload.Status
	if diff := cmp.Diff([]string{"abandon", "remediate", "start"}, status.Next); diff != "" {
		t.Errorf("next (-want +got):\n%s", diff)
	}
	var actions []string
	for _, item := range status.InFlight {
		actions = append(actions, item.Action)
	}
	if diff := cmp.Diff([]string{"abandon", "wait", "pause"}, actions); diff != "" {
		t.Errorf("in-flight actions (-want +got):\n%s", diff)
	}
	if status.Run == nil {
		t.Fatal("run = nil, want the stored run kept")
	}
	if len(status.Run.Settled) != 1 || status.Run.Settled[0].Action != "human" {
		t.Errorf("settled = %+v, want one item with action human", status.Run.Settled)
	}
	if len(status.AwaitingHuman) == 0 {
		t.Fatalf("awaitingHuman = %d items, want at least 1", len(status.AwaitingHuman))
	}
	if status.AwaitingHuman[0].ExcludedBy == nil {
		t.Errorf("awaitingHuman[0].excludedBy = nil, want it kept")
	}
	if b.out.String() != "" {
		t.Errorf("logged %q, want nothing for a clean report", b.out.String())
	}
}

func TestReporterSendsASnapshotWithQualifiedIDsUpTo200Characters(t *testing.T) {
	b := newBench(t)
	b.printing(fixtureStatus(t, "qualified-ids", ""), 0)
	b.record("s1", "442", "example/widgets")
	b.working("s1")
	stop := b.run(b.reporter(t))

	waitFor(t, "the report", func() bool { return len(b.server.MissionReports()) == 1 })
	stop()

	status := b.server.MissionReports()[0].Payload.Status
	if len(status.Blocked) != 2 {
		t.Fatalf("blocked = %d items, want 2", len(status.Blocked))
	}
	if len(status.CrossEpicEdges) != 2 {
		t.Fatalf("crossEpicEdges = %d items, want 2", len(status.CrossEpicEdges))
	}
	long := status.Blocked[1].Ticket.ID
	if !strings.HasSuffix(long, "#1234567") || len(long) <= 64 || len(long) > 200 {
		t.Errorf("long ticket id = %q (%d characters), want a qualified id between 65 and 200 characters", long, len(long))
	}
	if got := status.Blocked[0].Ticket.EpicID; got != "Example/Gadgets#820" {
		t.Errorf("epic id = %q, want Example/Gadgets#820", got)
	}
	if got := status.CrossEpicEdges[1].BlockerEpic; got == nil || *got != long {
		t.Errorf("blocker epic = %v, want %q", got, long)
	}
	if b.out.String() != "" {
		t.Errorf("logged %q, want nothing for a clean report", b.out.String())
	}
}

func TestReporterSendsTheSnapshotOfAFailedExitThatPrintedValidJSON(t *testing.T) {
	b := newBench(t)
	b.printing(epicStatus(t, ""), 3)
	b.record("s1", "352", "example/widgets")
	b.working("s1")
	b.run(b.reporter(t))

	waitFor(t, "the report", func() bool { return len(b.server.MissionReports()) == 1 })
}

func TestReporterDropsOutputItCannotSendAndSaysSoOnce(t *testing.T) {
	cases := map[string]struct {
		status     string
		body       string
		stopAfter  time.Duration
		wantInLog  string
		wantStderr string
	}{
		"an older flight-rules without the verb": {
			body:       "echo 'usage: flight-rules <command>'\necho 'unknown command: mission' >&2\nexit 2",
			wantInLog:  "not a version 1 mission status",
			wantStderr: "unknown command: mission",
		},
		"another version": {
			status:    epicStatus(t, `{"v":2}`),
			wantInLog: "not a version 1 mission status",
		},
		"a snapshot of another scope": {
			status:    epicStatus(t, `{"scope":{"kind":"epic","id":"999","title":"Other"}}`),
			wantInLog: "status is for epic 999, not epic 352",
		},
		"a command that never finishes": {
			stopAfter: 300 * time.Millisecond,
			body:      "exec sleep 30",
			wantInLog: "stopped after",
		},
		"output over the cap": {
			body:      "head -c 5000000 /dev/zero | tr '\\0' ' '",
			wantInLog: "printed more than 4194304 bytes",
		},
	}

	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			b := newBench(t)
			if tc.status != "" {
				b.printing(tc.status, 0)
			} else {
				b.installFlightRules(tc.body)
			}
			b.record("s1", "352", "example/widgets")
			b.working("s1")
			reporter := b.reporter(t)
			reporter.Timeout = time.Hour
			if tc.stopAfter != 0 {
				reporter.Timeout = tc.stopAfter
			}
			passes := b.countPasses(reporter, 4)
			stop := b.run(reporter)

			select {
			case <-passes:
			case <-time.After(30 * time.Second):
				t.Fatal("timed out waiting for the reporter to start a fourth pass")
			}
			stop()

			if ran := len(b.runs()); tc.stopAfter == 0 && ran < 3 {
				t.Errorf("the command ran %d times before the fourth pass, want at least 3", ran)
			}
			if reports := b.server.MissionRequests(); reports != 0 {
				t.Errorf("Dash received %d requests, want none", reports)
			}
			logged := b.out.String()
			if count := strings.Count(logged, "not reported"); count != 1 {
				t.Errorf("logged %d problems after several runs, want one:\n%s", count, logged)
			}
			if !strings.Contains(logged, tc.wantInLog) {
				t.Errorf("log = %q, want it to say %q", logged, tc.wantInLog)
			}
			if !strings.Contains(logged, tc.wantStderr) {
				t.Errorf("log = %q, want the stderr tail %q", logged, tc.wantStderr)
			}
		})
	}
}

func TestReporterStartsNothingWithoutFlightRules(t *testing.T) {
	b := newBench(t)
	b.record("s1", "352", "example/widgets")
	b.working("s1")
	stop := b.run(b.reporter(t))

	settle()
	stop()

	if b.server.MissionRequests() != 0 || b.out.String() != "" {
		t.Errorf("requests = %d, log = %q; want neither without flight-rules", b.server.MissionRequests(), b.out.String())
	}
}

func TestReporterRunsOnlyWhileTheClaimIsHeld(t *testing.T) {
	b := newBench(t)
	b.printing(epicStatus(t, ""), 0)
	b.record("s1", "352", "example/widgets")
	b.working("s1")
	b.holding.Set(false)
	b.run(b.reporter(t))

	settle()
	if ran := b.runs(); len(ran) != 0 {
		t.Fatalf("ran %v without the claim, want nothing", ran)
	}

	b.holding.Set(true)
	waitFor(t, "the report once the claim is held", func() bool { return len(b.server.MissionReports()) == 1 })
}

func TestReporterRunsOncePerScopeAndSkipsSessionsNotAtWork(t *testing.T) {
	b := newBench(t)
	b.printing(epicStatus(t, ""), 0)
	b.record("s1", "352", "example/widgets")
	b.record("s2", "352", "example/widgets")
	b.record("s3", "352", "example/gadgets")
	b.record("idle", "999", "example/widgets")
	b.working("s1")
	b.working("s2")
	b.working("s3")
	stop := b.run(b.reporter(t))

	waitFor(t, "both scopes", func() bool { return len(b.server.MissionReports()) == 2 })
	settle()
	stop()

	if got := len(b.runs()); got != 2 {
		t.Errorf("ran %d times, want once for each of the two scopes: %v", got, b.runs())
	}
	var repositories []string
	for _, report := range b.server.MissionReports() {
		repositories = append(repositories, *report.Payload.Repository)
	}
	if len(repositories) != 2 || repositories[0] == repositories[1] {
		t.Errorf("repositories = %v, want one report for each", repositories)
	}
}

func TestReporterAsksAgainOnlyOnceTheIntervalHasPassed(t *testing.T) {
	b := newBench(t)
	b.printing(epicStatus(t, ""), 0)
	b.record("s1", "352", "example/widgets")
	b.working("s1")
	reporter := b.reporter(t)
	reporter.Interval = 200 * time.Millisecond
	b.run(reporter)

	waitFor(t, "a second report", func() bool { return len(b.server.MissionReports()) >= 2 })
}

func TestReporterSlowsDownWhenDashRejectsTheKey(t *testing.T) {
	b := newBench(t)
	b.printing(epicStatus(t, ""), 0)
	b.record("s1", "352", "example/widgets")
	b.working("s1")
	b.server.ForceMissionStatus(http.StatusForbidden)
	reporter := b.reporter(t)
	reporter.Interval = time.Millisecond
	reporter.RejectedWait = time.Hour
	stop := b.run(reporter)

	waitFor(t, "the refused request", func() bool { return b.server.MissionRequests() >= 1 })
	settle()
	stop()

	if got := b.server.MissionRequests(); got != 1 {
		t.Errorf("Dash received %d requests after refusing the key, want one", got)
	}
	if got := strings.Count(b.out.String(), "reporting mission status again later"); got != 1 {
		t.Errorf("logged the rejection %d times, want once:\n%s", got, b.out.String())
	}
}

func TestReporterLogsAFailedSendOnceAndKeepsTrying(t *testing.T) {
	b := newBench(t)
	b.printing(epicStatus(t, ""), 0)
	b.record("s1", "352", "example/widgets")
	b.working("s1")
	b.server.ForceMissionStatus(http.StatusServiceUnavailable)
	reporter := b.reporter(t)
	reporter.Interval = time.Millisecond
	b.run(reporter)

	waitFor(t, "three requests", func() bool { return b.server.MissionRequests() >= 3 })
	if got := strings.Count(b.out.String(), "not reported"); got != 1 {
		t.Errorf("logged %d failures, want once:\n%s", got, b.out.String())
	}

	b.server.ForceMissionStatus(0)
	waitFor(t, "the report after Dash recovers", func() bool { return len(b.server.MissionReports()) >= 1 })
}
