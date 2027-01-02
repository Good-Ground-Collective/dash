package tasks_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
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

func (l dashLink) RunCredentials(ctx context.Context, taskID, claimID string) (dash.RunCredentials, error) {
	return l.client.RunCredentials(ctx, testBenchID, testKey, taskID, claimID)
}

func (l dashLink) ReportTaskUpdate(ctx context.Context, message standards.TaskUpdateV1) (dash.TaskLease, error) {
	return l.client.ReportTaskUpdate(ctx, testBenchID, testKey, message)
}

func (l dashLink) ReportTaskResult(ctx context.Context, message standards.TaskResultV1) error {
	return l.client.ReportTaskResult(ctx, testBenchID, testKey, message)
}

func (l dashLink) FetchChatMessages(ctx context.Context, taskID, claimID string, take dash.MessageTake) (dash.ChatMessages, error) {
	return l.client.FetchChatMessages(ctx, testBenchID, testKey, taskID, claimID, take)
}

func (l dashLink) AckChatMessages(ctx context.Context, taskID, claimID string, messageIDs []string) error {
	return l.client.AckChatMessages(ctx, testBenchID, testKey, taskID, claimID, messageIDs)
}

func (l dashLink) ReportTranscript(ctx context.Context, taskID, claimID string, entries []dash.TranscriptEntry) error {
	return l.client.ReportTranscript(ctx, testBenchID, testKey, taskID, claimID, entries)
}

func (l dashLink) ReportDeltas(ctx context.Context, taskID, claimID, text string) error {
	return l.client.ReportDeltas(ctx, testBenchID, testKey, taskID, claimID, text)
}

func (l dashLink) ReportSessionOptions(ctx context.Context, taskID, claimID string, options dash.SessionOptions) error {
	return l.client.ReportSessionOptions(ctx, testBenchID, testKey, taskID, claimID, options)
}

func (l dashLink) FetchTaskImage(ctx context.Context, taskID, claimID, sha256 string) (dash.TaskImage, error) {
	return l.client.FetchTaskImage(ctx, testBenchID, testKey, taskID, claimID, sha256)
}

// spyLink watches the calls to Dash, and can offer more than Dash does or
// change what a claim answers.
type spyLink struct {
	tasks.Link

	mu         sync.Mutex
	fetches    int
	claims     []string
	offerAll   []string
	refuse     map[string]bool
	kind       string
	repository *string
	limits     *standards.TaskAssignedV1PayloadLimits
	earlier    []standards.TaskAssignedV1PayloadEarlierElem

	chat chatSpy

	waitingUpdateFailures int
	resultFailures        int
	renewals              int
	beforeResult          func()

	readingUpdateFailures int

	credentialFetches int
	// rework changes what a claim answers about whose credentials the task runs
	// with, and reanswer what Dash answers as credentials.
	rework   func(*standards.TaskAssignedV1Payload)
	reanswer func(dash.RunCredentials) dash.RunCredentials
	// leaseLostOnRefresh answers every fetch of credentials after the first as
	// Dash does a lost lease.
	leaseLostOnRefresh bool
}

func (l *spyLink) RunCredentials(ctx context.Context, taskID, claimID string) (dash.RunCredentials, error) {
	l.mu.Lock()
	l.credentialFetches++
	lost := l.leaseLostOnRefresh && l.credentialFetches > 1
	reanswer := l.reanswer
	l.mu.Unlock()

	if lost {
		return dash.RunCredentials{}, dash.ErrTaskLeaseLost
	}
	credentials, err := l.Link.RunCredentials(ctx, taskID, claimID)
	if err == nil && reanswer != nil {
		credentials = reanswer(credentials)
	}
	return credentials, err
}

func (l *spyLink) fetchedCredentials() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.credentialFetches
}

func (l *spyLink) ReportTaskUpdate(ctx context.Context, message standards.TaskUpdateV1) (dash.TaskLease, error) {
	l.mu.Lock()
	fail := l.waitingUpdateFailures > 0 && message.Payload.State == "waiting-on-you"
	if fail {
		l.waitingUpdateFailures--
	}
	if l.readingUpdateFailures > 0 && message.Payload.RateLimit != nil {
		l.readingUpdateFailures--
		fail = true
	}
	l.mu.Unlock()

	if fail {
		return dash.TaskLease{}, errors.New("the link to Dash is out of reach")
	}
	return l.Link.ReportTaskUpdate(ctx, message)
}

func (l *spyLink) ReportTaskResult(ctx context.Context, message standards.TaskResultV1) error {
	if l.beforeResult != nil {
		l.beforeResult()
	}

	l.mu.Lock()
	fail := l.resultFailures > 0
	if fail {
		l.resultFailures--
	}
	l.mu.Unlock()

	if fail {
		return errors.New("the link to Dash is out of reach")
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
	offers, err := l.Link.FetchTasks(ctx)
	if err != nil {
		return dash.TaskOffers{}, err
	}
	offers.Offers = nil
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
	repository := l.repository
	limits := l.limits
	rework := l.rework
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
	if repository != nil {
		assigned.Payload.Repository = repository
	}
	if limits != nil {
		assigned.Payload.Limits = *limits
	}
	if rework != nil {
		rework(&assigned.Payload)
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

// helperRunner answers the test binary as the runner. started counts the
// processes that began running, which each leave a launch file in out, and not
// the calls to Command, which come before the process is started.
type helperRunner struct {
	behaviour    string
	commandDelay time.Duration
	out          string
}

func (r *helperRunner) Command(ctx context.Context) (string, string, error) {
	if !sleepFor(ctx, r.commandDelay) {
		return "", "", ctx.Err()
	}
	return os.Args[0], r.behaviour, nil
}

func (r *helperRunner) started() int {
	launched, err := filepath.Glob(filepath.Join(r.out, launchPrefix+"*"))
	if err != nil {
		return -1
	}
	return len(launched)
}

type staticEnv struct{ environment tasks.Environment }

func (e staticEnv) Environment(context.Context) (tasks.Environment, error) {
	return e.environment, nil
}

type failingEnv struct{ err error }

func (e failingEnv) Environment(context.Context) (tasks.Environment, error) {
	return tasks.Environment{}, e.err
}

// staticPlugins answers the enabled plugins by their ids, with servers and
// serversErr for the heartbeats plugin when it is one of them.
type staticPlugins struct {
	enabled    []string
	servers    map[string]harness.MCPServer
	serversErr error
	err        error
}

func (p staticPlugins) Enabled(context.Context, string, string, []string) ([]harness.EnabledPlugin, error) {
	var enabled []harness.EnabledPlugin
	for _, id := range p.enabled {
		plugin := harness.EnabledPlugin{ID: id}
		if id == harness.HeartbeatsPlugin {
			plugin.MCPServers, plugin.MCPServersErr = p.servers, p.serversErr
		}
		enabled = append(enabled, plugin)
	}
	return enabled, p.err
}

type failingWorkspaces struct{ err error }

func (w failingWorkspaces) Prepare(context.Context, standards.TaskAssignedV1) (string, error) {
	return "", w.err
}

func (failingWorkspaces) Release(context.Context, string) error { return nil }

func (failingWorkspaces) Started(context.Context, string, tasks.RunnerProcess) error { return nil }

func (failingWorkspaces) Remember(context.Context, string, tasks.Session) error { return nil }

func (failingWorkspaces) Sessions(context.Context) ([]tasks.LedgerEntry, error) { return nil, nil }

func (failingWorkspaces) Shelve(context.Context, string) error { return nil }

func (failingWorkspaces) ReleaseAll(context.Context, time.Time) error { return nil }

func (failingWorkspaces) SeeClones(context.Context) error { return nil }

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

type fixedSettings struct {
	mu     sync.Mutex
	reason string
}

func (s *fixedSettings) Blocker(context.Context) (string, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.reason, s.reason != ""
}

type watchedWorkspaces struct {
	*tasks.TempWorkspaces

	prepareDelay time.Duration
	releaseErr   error

	// onPrepare, when set, is called as each folder is asked for.
	onPrepare func()

	mu       sync.Mutex
	prepared int
	released []string
}

func (w *watchedWorkspaces) Prepare(ctx context.Context, task standards.TaskAssignedV1) (string, error) {
	w.mu.Lock()
	w.prepared++
	w.mu.Unlock()
	if w.onPrepare != nil {
		w.onPrepare()
	}
	if !sleepFor(ctx, w.prepareDelay) {
		return "", ctx.Err()
	}
	return w.TempWorkspaces.Prepare(ctx, task)
}

func (w *watchedWorkspaces) Release(ctx context.Context, taskID string) error {
	err := w.TempWorkspaces.Release(ctx, taskID)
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

func (w *watchedWorkspaces) preparations() int {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.prepared
}

func (w *watchedWorkspaces) wasReleased(taskID string) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	return slices.Contains(w.released, taskID)
}

// defaultPersonalCredentials are what a task queued without credentials of its
// own runs with: a Claude token and no GitHub.
func defaultPersonalCredentials() *dash.RunCredentials {
	return &dash.RunCredentials{Claude: dash.ClaudeCredential{TokenID: "personal-token-1", Token: "fake-default-claude-value"}}
}

// bench is a Supervisor wired to a fake Dash and the fake runner.
type bench struct {
	t          *testing.T
	server     *dashtest.Server
	link       *spyLink
	runner     *helperRunner
	workspaces *watchedWorkspaces
	out        string
	agentic    string
	output     *syncBuffer
	supervisor *tasks.Supervisor
	stopped    <-chan struct{}
}

func newBench(t *testing.T, behaviour string) *bench {
	t.Helper()

	server := dashtest.New(t, dashtest.Options{APIKey: testKey, BenchID: testBenchID, PersonalCredentials: defaultPersonalCredentials()})
	client, err := dash.New(server.URL, nil)
	if err != nil {
		t.Fatalf("dash.New(%q) failed: %v", server.URL, err)
	}

	out := t.TempDir()
	b := &bench{
		t:          t,
		server:     server,
		link:       &spyLink{Link: dashLink{client: client}},
		runner:     &helperRunner{behaviour: behaviour, out: out},
		workspaces: &watchedWorkspaces{TempWorkspaces: &tasks.TempWorkspaces{Root: t.TempDir()}},
		out:        out,
		agentic:    t.TempDir(),
		output:     &syncBuffer{},
	}
	restoreTaskStateAccess(t, b.agentic)
	b.supervisor = &tasks.Supervisor{
		Link:       b.link,
		Runner:     b.runner,
		Workspaces: b.workspaces,
		States:     &runstate.Store{Dir: filepath.Join(t.TempDir(), "runs")},
		Out:        b.output,
		Plugins: staticPlugins{enabled: []string{
			"dash-heartbeats@dash", "flight-rules@flight-rules", "superpowers@claude-plugins-official",
		}},
		Env: staticEnv{tasks.Environment{
			ClaudePath:      "/tools/claude",
			ToolDirs:        []string{"/tools/node", "/tools/git"},
			AgenticStateDir: b.agentic,
			DashStateDir:    "/state/dash",
		}},
		Environ: func() []string {
			return append(os.Environ(), helperVariable+"=1", outputVariable+"="+b.out, "INHERITED=yes", "PATH=/usr/bin")
		},
		PollEvery:      5 * time.Millisecond,
		MessagePoll:    5 * time.Millisecond,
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

// restoreTaskStateAccess makes the task state folder under root listable again
// when the test ends, so that the temporary folder can be deleted.
func restoreTaskStateAccess(t *testing.T, root string) {
	t.Helper()

	t.Cleanup(func() {
		err := os.Chmod(filepath.Join(root, ".tasks"), 0o700)
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			t.Errorf("restore the task state folder: %v", err)
		}
	})
}

// start runs the Supervisor until the test ends, and answers a function that
// stops it and waits for it.
func (b *bench) start() (stop func()) {
	b.t.Helper()

	ctx, cancel := context.WithCancel(context.Background())
	b.stopped = ctx.Done()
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
