package tasks

import (
	"context"
	"errors"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/messageid"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// report sends the task's result, trying again while Dash is out of reach. A
// stopping daemon finishes the call already in flight, so a finished task's
// result is still sent, but it makes no further attempts after a failed one.
// It answers whether Dash accepted the result, and records on the run whether
// an accepted result ends the task for good: a lost lease, giving up and a
// stopping daemon all leave it not ended.
func (t *taskRun) report(ctx context.Context, payload standards.TaskResultV1Payload) bool {
	s := t.supervisor

	message := standards.TaskResultV1{
		SchemaVersion: standards.TaskResultV1Version,
		Kind:          "task.result",
		ID:            messageid.New(),
		EmittedAt:     s.now().UTC(),
		Payload:       payload,
	}

	for attempt := range resultAttempts {
		call, cancel := context.WithTimeout(context.WithoutCancel(ctx), callTimeout)
		err := s.Link.ReportTaskResult(call, message)
		cancel()

		switch {
		case err == nil:
			s.say("task %s: reported %s", payload.TaskID, payload.Outcome)
			t.ended = t.endsChat(payload)
			return true
		case errors.Is(err, dash.ErrTaskLeaseLost):
			s.say("task %s: Dash no longer holds this claim, result dropped", payload.TaskID)
			return false
		case attempt == resultAttempts-1:
			s.say("task %s: could not report the result: %v", payload.TaskID, err)
			return false
		}
		if !sleep(ctx, s.resultRetry()) {
			s.say("task %s: stopping, result not reported: %v", payload.TaskID, err)
			return false
		}
	}
	return false
}

// fail reports a task that never got a runner as failed.
func (t *taskRun) fail(ctx context.Context, code, message string) {
	t.report(ctx, t.resultPayload(standards.TaskResultV1PayloadOutcomeFailed, &standards.TaskResultV1PayloadFailure{
		Code:    code,
		Message: t.redacted(message),
	}))
}

// reportState tells Dash the task's state, trying again while Dash is out of
// reach, as report does for a result.
func (t *taskRun) reportState(ctx context.Context, state string) {
	s := t.supervisor
	for attempt := range resultAttempts {
		if t.update(ctx, nil, state, nil) {
			s.say("task %s: reported %s", t.assigned.TaskID, state)
			return
		}
		if attempt == resultAttempts-1 {
			s.say("task %s: could not report %s", t.assigned.TaskID, state)
			return
		}
		if !sleep(ctx, s.resultRetry()) {
			s.say("task %s: stopping, %s not reported", t.assigned.TaskID, state)
			return
		}
	}
}
