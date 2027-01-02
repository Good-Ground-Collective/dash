package tasks

import (
	"cmp"
	"context"
	"errors"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/messageid"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// supervise reads the runner's lines, renews the lease and enforces the limits
// until the runner's output ends.
func (t *taskRun) supervise(ctx context.Context, runner runnerProcess, renewal *time.Ticker, limit *time.Timer) {
	defer func() {
		if t.killTimer != nil {
			t.killTimer.Stop()
		}
	}()

	done := ctx.Done()
	lines := runner.pipes().lines
	revoked := t.folder.revocation()
	for lines != nil {
		var kill <-chan time.Time
		if t.killTimer != nil {
			kill = t.killTimer.C
		}

		select {
		case event, open := <-lines:
			if !open {
				lines = nil
				if t.restriction.pending() {
					t.refuseRestriction(runner)
				}
				continue
			}
			t.noteOutput(limit, event.line)
			if t.restriction.pending() {
				t.checkRestriction(runner, event)
				continue
			}
			t.handle(ctx, runner, event)
		case <-t.restriction.overdue():
			t.refuseRestriction(runner)
		case <-renewal.C:
			t.renew(ctx, runner)
		case <-limit.C:
			t.limitReached()
			t.stop(runner, reasonShutdown)
		case <-revoked:
			revoked = nil
			t.noteCredentialsRevoked()
			t.stop(runner, reasonCredentialsRevoked)
		case <-kill:
			t.killRunner(runner)
		case <-done:
			done = nil
			t.shutDown = true
			t.stop(runner, reasonShutdown)
		}
	}
}

// renew sends the update Dash has not yet heard, or else renews the lease.
func (t *taskRun) renew(ctx context.Context, runner runnerProcess) {
	if unsent := t.unsent; unsent != nil && t.update(ctx, runner, unsent.state, unsent.questionID) {
		return
	}
	lease, err := t.callLease(ctx, func(call context.Context) (dash.TaskLease, error) {
		return t.supervisor.Link.RenewTaskLease(call, t.assigned.TaskID, t.assigned.ClaimID)
	})
	t.noteLease(runner, lease, err)
}

func (t *taskRun) killRunner(runner runnerProcess) {
	if err := runner.kill(); err != nil {
		t.supervisor.say("task %s: kill the runner: %v", t.assigned.TaskID, err)
	}
}

// stop asks the runner to cancel for the reason and kills its process group
// when it has not ended after the cancel grace. With no runner, it cancels the
// preparation and kills nothing. A second stop changes nothing.
func (t *taskRun) stop(runner runnerProcess, reason string) {
	if t.stopping {
		return
	}
	t.stopping = true
	if runner == nil {
		t.supervisor.say("task %s: stopping the preparation (%s)", t.assigned.TaskID, reason)
		t.abort()
		return
	}
	t.supervisor.say("task %s: stopping the runner (%s)", t.assigned.TaskID, reason)
	if err := runner.sendFirst(cancelLine{Type: "cancel", Reason: reason}); err != nil {
		t.supervisor.say("task %s: %v", t.assigned.TaskID, err)
	}
	t.killTimer = time.NewTimer(t.supervisor.cancelGrace())
}

func (t *taskRun) callLease(ctx context.Context, call func(context.Context) (dash.TaskLease, error)) (dash.TaskLease, error) {
	ctx, cancel := context.WithTimeout(ctx, callTimeout)
	defer cancel()
	return call(ctx)
}

// noteLease acts on Dash's answer to a renewal or an update.
func (t *taskRun) noteLease(runner runnerProcess, lease dash.TaskLease, err error) {
	switch {
	case errors.Is(err, dash.ErrTaskLeaseLost):
		t.leaseLost = true
		t.stop(runner, reasonLeaseLost)
	case err != nil:
		t.supervisor.say("task %s: could not renew the lease: %v", t.assigned.TaskID, err)
	default:
		t.noteStopRequests(runner, lease)
	}
}

func (t *taskRun) handle(ctx context.Context, runner runnerProcess, event lineEvent) {
	if event.err != nil {
		t.supervisor.say("task %s: %v", t.assigned.TaskID, event.err)
		return
	}

	switch line := t.masked(event.line).(type) {
	case sessionLine:
		if t.adoptSession(line.SessionID) {
			t.sessionID = line.SessionID
		}
		t.relay.note(line)
		t.remember(ctx, sessionRunning)
		t.update(ctx, runner, stateRunning, nil)
	case rateLimitLine:
		t.relayRateLimit(ctx, runner, line)
	case permissionWaitingLine:
		t.update(ctx, runner, stateWaiting, &line.QuestionID)
	case permissionSettledLine:
		t.update(ctx, runner, stateRunning, nil)
	case artifactLine:
		t.artifact = &line
	case idleLine:
		line.SessionID = t.reportedSession(line.SessionID)
		t.idle = &line
	case resultLine:
		line.SessionID = t.reportedSession(line.SessionID)
		t.noteResult(line, event.readAt)
	default:
		t.relay.note(line)
	}
}

// relayRateLimit sends the reading with an update that repeats where the task
// stands.
func (t *taskRun) relayRateLimit(ctx context.Context, runner runnerProcess, line rateLimitLine) {
	reading, ok := line.reading()
	if !ok {
		return
	}
	t.rateLimit = &reading
	t.update(ctx, runner, cmp.Or(t.state, stateRunning), t.questionID)
}

// update tells Dash the task's state, which also renews its lease. It answers
// whether Dash answered, so a caller whose update failed can renew the lease
// another way.
func (t *taskRun) update(ctx context.Context, runner runnerProcess, state string, questionID *string) bool {
	t.seq++
	t.rememberSeq(ctx)
	t.state, t.questionID = state, questionID
	payload := standards.TaskUpdateV1Payload{
		TaskID:     t.assigned.TaskID,
		ClaimID:    t.assigned.ClaimID,
		State:      state,
		QuestionID: questionID,
		Seq:        &t.seq,
		RateLimit:  t.rateLimit,
	}
	if t.sessionID != "" {
		payload.SessionID = &t.sessionID
	}
	message := standards.TaskUpdateV1{
		SchemaVersion: standards.TaskUpdateV1Version,
		Kind:          "task.update",
		ID:            messageid.New(),
		EmittedAt:     t.supervisor.now().UTC(),
		Payload:       payload,
	}

	lease, err := t.callLease(ctx, func(call context.Context) (dash.TaskLease, error) {
		return t.supervisor.Link.ReportTaskUpdate(call, message)
	})
	answered := err == nil || errors.Is(err, dash.ErrTaskLeaseLost)
	t.unsent = nil
	if answered {
		t.rateLimit = nil
	} else {
		t.unsent = &unsentUpdate{state: state, questionID: questionID}
	}
	t.noteLease(runner, lease, err)
	return answered
}
