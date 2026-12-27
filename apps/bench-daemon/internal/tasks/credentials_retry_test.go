package tasks_test

import (
	"context"
	"errors"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// failingCredentials is a Link whose first fetches of credentials fail, each
// with the next of failures. With always set every fetch fails with it.
type failingCredentials struct {
	tasks.Link

	mu       sync.Mutex
	failures []error
	always   error
	asked    int
}

func (l *failingCredentials) RunCredentials(ctx context.Context, taskID, claimID string) (dash.RunCredentials, error) {
	l.mu.Lock()
	l.asked++
	failure := l.always
	if len(l.failures) > 0 {
		failure, l.failures = l.failures[0], l.failures[1:]
	}
	l.mu.Unlock()

	if failure != nil {
		return dash.RunCredentials{}, failure
	}
	return l.Link.RunCredentials(ctx, taskID, claimID)
}

func (l *failingCredentials) times() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.asked
}

// newRetryBench is a bench whose fetches of credentials fail as link says.
func newRetryBench(t *testing.T, link *failingCredentials, retry time.Duration) *bench {
	t.Helper()

	b := newBench(t, "done")
	link.Link = b.link.Link
	b.link.Link = link
	b.supervisor.CredentialsRetry = retry
	return b
}

func status(code int) error { return &dash.StatusError{Path: "/run-credentials", Status: code} }

// unreachable is the error the Dash client answers when nothing listens.
func unreachable(t *testing.T) error {
	t.Helper()

	client, err := dash.New("http://127.0.0.1:1", nil)
	if err != nil {
		t.Fatal(err)
	}
	_, err = client.RunCredentials(t.Context(), testBenchID, testKey, "task-1", "claim-1")
	if _, ok := errors.AsType[*url.Error](err); !ok {
		t.Fatalf("RunCredentials() with nothing listening = %v, want a network error", err)
	}
	return err
}

func TestSupervisorAsksForCredentialsAgainWhileDashFails(t *testing.T) {
	cases := []struct {
		name     string
		failures []error
	}{
		{"a 502", []error{status(502)}},
		{"a 500 and a 503", []error{status(500), status(503)}},
		{"no network", []error{unreachable(t)}},
		{"a call that ran out of time", []error{context.DeadlineExceeded}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			link := &failingCredentials{failures: tc.failures}
			b := newRetryBench(t, link, time.Millisecond)
			b.server.QueuePersonalTask("Why?", "research", personalCredentials())
			b.start()

			got := b.waitForResult().Payload

			if got.Outcome != standards.TaskResultV1PayloadOutcomeDone {
				t.Errorf("result = %q %+v, want done", got.Outcome, got.Failure)
			}
			if got, want := link.times(), len(tc.failures)+1; got != want {
				t.Errorf("asked for credentials %d times, want %d", got, want)
			}
		})
	}
}

func TestSupervisorGivesUpOnCredentials(t *testing.T) {
	cases := []struct {
		name      string
		failure   error
		wantAsked int
	}{
		{"a Dash that keeps failing", status(503), 5},
		{"a bad request", status(400), 1},
		{"a task Dash does not know", status(404), 1},
		{"a conflict", status(409), 1},
		{"too many requests", status(429), 1},
		{"a refused key", dash.ErrKeyRejected, 1},
		{"an answer that cannot be used", errors.New("read the run credentials: there is no Claude token"), 1},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			link := &failingCredentials{always: tc.failure}
			b := newRetryBench(t, link, time.Millisecond)
			b.server.QueuePersonalTask("Why?", "research", personalCredentials())
			b.start()

			got := b.waitForResult().Payload

			if got.Failure == nil || got.Failure.Code != "credentials_unavailable" {
				t.Errorf("result = %q %+v, want failed credentials_unavailable", got.Outcome, got.Failure)
			}
			if got := link.times(); got != tc.wantAsked {
				t.Errorf("asked for credentials %d times, want %d", got, tc.wantAsked)
			}
			if started := b.runner.started(); started != 0 {
				t.Errorf("started %d runners, want 0", started)
			}
		})
	}
}

func TestSupervisorReportsNothingWhenTheFirstFetchFindsTheLeaseLost(t *testing.T) {
	link := &failingCredentials{always: dash.ErrTaskLeaseLost}
	b := newRetryBench(t, link, time.Millisecond)
	taskID := b.server.QueuePersonalTask("Why?", "research", personalCredentials())
	stop := b.start()

	waitFor(t, "the task to be dropped", func() bool {
		return strings.Contains(b.output.String(), "task "+taskID+": stopped before the runner started, nothing reported")
	})
	stop()

	if got := link.times(); got != 1 {
		t.Errorf("asked for credentials %d times, want 1", got)
	}
	if results := b.server.TaskResults(); len(results) != 0 {
		t.Errorf("reported %d results after the lease was lost, want 0", len(results))
	}
	if started := b.runner.started(); started != 0 {
		t.Errorf("started %d runners, want 0", started)
	}
}

func TestSupervisorStopsAskingForCredentialsWhenTheTaskStops(t *testing.T) {
	cases := []struct {
		name string
		stop func(b *bench, taskID string, stop func())
	}{
		{"the owner cancels", func(b *bench, taskID string, _ func()) {
			b.server.RequestTaskCancel(taskID)
			if got := b.waitForResult().Payload; got.Outcome != standards.TaskResultV1PayloadOutcomeCancelled {
				b.t.Errorf("result = %q %+v, want cancelled", got.Outcome, got.Failure)
			}
		}},
		{"the daemon stops", func(b *bench, _ string, stop func()) {
			stop()
			if results := b.server.TaskResults(); len(results) != 0 {
				b.t.Errorf("reported %d results while stopping, want 0", len(results))
			}
		}},
		{"the lease is lost", func(b *bench, taskID string, _ func()) {
			b.server.ExpireTaskLease(taskID)
			waitFor(b.t, "the task to be dropped", func() bool {
				return strings.Contains(b.output.String(), "stopped before the runner started")
			})
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			link := &failingCredentials{always: status(502)}
			b := newRetryBench(t, link, time.Hour)
			taskID := b.server.QueuePersonalTask("Why?", "chat", personalCredentials())
			stop := b.start()
			waitFor(t, "the first fetch", func() bool { return link.times() == 1 })

			tc.stop(b, taskID, stop)

			if got := link.times(); got != 1 {
				t.Errorf("asked for credentials %d times, want 1", got)
			}
			if started := b.runner.started(); started != 0 {
				t.Errorf("started %d runners, want 0", started)
			}
		})
	}
}
