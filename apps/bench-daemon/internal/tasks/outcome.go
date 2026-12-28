package tasks

import (
	"cmp"
	"fmt"
	"strings"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harnessupdate"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// outcome decides what the task's result says, from what the runner reported,
// how the daemon stopped it and how it exited.
func (t *taskRun) outcome(runner runnerProcess) standards.TaskResultV1Payload {
	if result, decided := t.revokedResult(); decided {
		return result
	}

	reported := t.result
	switch {
	case t.restriction.refused:
		return t.resultPayload(standards.TaskResultV1PayloadOutcomeFailed, t.unconfirmedFailure(runner))
	case reported != nil && reported.Outcome == outcomeDone:
		return t.resultPayload(standards.TaskResultV1PayloadOutcomeDone, nil)
	case t.silent:
		return t.resultPayload(standards.TaskResultV1PayloadOutcomeFailed, &standards.TaskResultV1PayloadFailure{
			Code:    codeSilenceLimit,
			Message: messageSilenceLimit,
		})
	case t.timedOut || (reported != nil && reported.Outcome == outcomeTimedOut):
		return t.resultPayload(standards.TaskResultV1PayloadOutcomeFailed, &standards.TaskResultV1PayloadFailure{
			Code:    codeTimeLimit,
			Message: messageTimeLimit,
		})
	case reported != nil && reported.Outcome == outcomeCancelled, reported == nil && t.ownerCancelled:
		return t.resultPayload(standards.TaskResultV1PayloadOutcomeCancelled, nil)
	case reported != nil:
		return t.resultPayload(standards.TaskResultV1PayloadOutcomeFailed, &standards.TaskResultV1PayloadFailure{
			Code:    cmp.Or(reported.FailureCode, codeRunnerError),
			Message: t.redacted(cmp.Or(strings.Join(reported.Errors, "; "), "the runner reported that the task failed")),
		})
	}

	message := cmp.Or(t.redacted(runner.pipes().stderr.String()), fmt.Sprintf("the runner exited without a result: %v", runner.exitError()))
	return t.resultPayload(standards.TaskResultV1PayloadOutcomeFailed, &standards.TaskResultV1PayloadFailure{
		Code:    codeRunnerError,
		Message: message,
	})
}

// resultPayload is the task.result payload for an outcome, with what the
// runner reported about the session, the answer and its cost.
func (t *taskRun) resultPayload(outcome standards.TaskResultV1PayloadOutcome, failed *standards.TaskResultV1PayloadFailure) standards.TaskResultV1Payload {
	payload := standards.TaskResultV1Payload{
		TaskID:    t.assigned.TaskID,
		ClaimID:   t.assigned.ClaimID,
		Outcome:   outcome,
		Failure:   failed,
		StartedAt: t.startedAt.UTC(),
		EndedAt:   t.supervisor.now().UTC(),
	}

	sessionID := t.sessionID
	if reported := t.result; reported != nil {
		sessionID = cmp.Or(reported.SessionID, sessionID)
		payload.CostUsd = reported.CostUSD
		payload.NumTurns = reported.NumTurns
		if outcome == standards.TaskResultV1PayloadOutcomeDone {
			if reported.Answer != "" {
				payload.Answer = &reported.Answer
			}
			if reported.ArtifactID != "" {
				payload.ArtifactID = &reported.ArtifactID
				payload.ArtifactVersion = reported.Version
			}
		}
	}
	if t.isChat() {
		t.totalLives(&payload)
	}
	if outcome == standards.TaskResultV1PayloadOutcomeDone && payload.ArtifactID == nil && t.artifact != nil && t.artifact.Verdict == "accepted" {
		payload.ArtifactID = &t.artifact.ArtifactID
		payload.ArtifactVersion = &t.artifact.Version
	}
	if sessionID != "" {
		payload.SessionID = &sessionID
	}
	return payload
}

// redacted masks the run's credentials and anything shaped like a secret in
// text, and keeps the end of it that Dash accepts.
func (t *taskRun) redacted(text string) string {
	return harnessupdate.TailUnits(t.secrets.Redact(text), maxFailureUnits)
}
