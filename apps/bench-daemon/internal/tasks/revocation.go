package tasks

import (
	"context"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	reasonCredentialsRevoked  = "credentials_revoked"
	codeCredentialsRevoked    = "credentials_revoked"
	messageCredentialsRevoked = "the credentials of this run were revoked"
)

// noteStopRequests acts on what Dash asks of a run in its answer to a renewal
// or an update. An owner's cancel and revoked credentials can come together or
// one after the other. A chat already reported resumable has no credentials in
// use, so a revocation then changes nothing.
func (t *taskRun) noteStopRequests(runner *child, lease dash.TaskLease) {
	revoked := lease.CredentialsRevoked && !t.suspended
	if lease.CancelRequested {
		t.ownerCancelled = true
	}
	if revoked {
		t.noteCredentialsRevoked()
	}

	switch {
	case lease.CancelRequested:
		t.stop(runner, reasonOwner)
	case revoked:
		t.stop(runner, reasonCredentialsRevoked)
	}
}

// noteCredentialsRevoked records that the run's credentials were revoked and
// removes its token file, at once and ahead of any grace the runner is given to
// stop. A runner that had finished before this was heard keeps its result.
func (t *taskRun) noteCredentialsRevoked() {
	if !t.credentialsRevoked {
		t.finishedBeforeRevocation = t.result != nil && t.result.Outcome == outcomeDone
	}
	t.credentialsRevoked = true
	t.folder.revoke()
}

// noteRefusedRefresh picks up a revocation that only a refresh of the token
// heard of, when the runner ended before the loop reading it got to it.
func (t *taskRun) noteRefusedRefresh() {
	select {
	case <-t.folder.revocation():
		t.noteCredentialsRevoked()
	default:
	}
}

// revokedResult is the result of a run that revoked credentials decide, and
// false for a run they do not: one whose credentials still stand, or whose
// runner had finished first. An owner's cancel wins over the revocation.
func (t *taskRun) revokedResult() (standards.TaskResultV1Payload, bool) {
	switch {
	case !t.credentialsRevoked || t.finishedBeforeRevocation:
		return standards.TaskResultV1Payload{}, false
	case t.ownerCancelled:
		return t.resultPayload(standards.TaskResultV1PayloadOutcomeCancelled, nil), true
	}
	return t.resultPayload(standards.TaskResultV1PayloadOutcomeFailed, &standards.TaskResultV1PayloadFailure{
		Code:    codeCredentialsRevoked,
		Message: messageCredentialsRevoked,
	}), true
}

// awaitsResume says whether the task is a chat that Dash resumes, unless it
// takes a finished result of it first: its credentials were revoked and its
// owner did not cancel it.
func (t *taskRun) awaitsResume() bool {
	return t.isChat() && t.credentialsRevoked && !t.ownerCancelled
}

// keepForResume records a chat that awaits its resume as resumable, with the
// session and totals its result carries. It is written before the result is
// reported, because Dash may offer the chat again as soon as it has it.
func (t *taskRun) keepForResume(ctx context.Context, result standards.TaskResultV1Payload) {
	if !t.awaitsResume() {
		return
	}
	if result.SessionID != nil {
		t.sessionID = *result.SessionID
	}
	if result.CostUsd != nil {
		t.costUSD = *result.CostUsd
	}
	if result.NumTurns != nil {
		t.turns = *result.NumTurns
	}
	t.remember(ctx, sessionResumable)
}

// revoke stops refreshing the token for good and removes the token file, and
// leaves the run's folder to the runner still in it. It waits for the
// refreshing goroutine, so that goroutine must not call it. A nil keeper, as
// during preparation, holds no token.
func (k *folderKeeper) revoke() {
	if k == nil {
		return
	}
	if k.cancel != nil {
		k.cancel()
	}
	k.finished.Wait()
	k.removeRevokedToken()
}

func (k *folderKeeper) removeRevokedToken() {
	if err := k.identity.folder.RemoveToken(); err != nil {
		k.supervisor.say("task %s: %v", k.taskID, err)
	}
}

// revocation is closed once a refresh of the token is refused because the run's
// credentials were revoked.
func (k *folderKeeper) revocation() <-chan struct{} {
	if k == nil {
		return nil
	}
	return k.revoked
}
