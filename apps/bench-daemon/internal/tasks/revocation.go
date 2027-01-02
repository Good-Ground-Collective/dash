package tasks

import (
	"time"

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
func (t *taskRun) noteStopRequests(runner runnerProcess, lease dash.TaskLease) {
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
// removes its token files, at once and ahead of any grace the runner is given to
// stop. A runner that had finished before this was heard keeps its result, also
// when its result is still waiting to be handled, as noteResult says.
func (t *taskRun) noteCredentialsRevoked() {
	if !t.credentialsRevoked {
		t.revokedAt = time.Now()
		t.finishedBeforeRevocation = t.result != nil && t.result.Outcome == outcomeDone
	}
	t.credentialsRevoked = true
	t.folder.revoke()
}

// noteResult keeps the runner's result. One read before the revocation was
// heard, while the daemon waited for the answer that told of it, came first.
func (t *taskRun) noteResult(line resultLine, readAt time.Time) {
	t.result = &line
	if t.credentialsRevoked && line.Outcome == outcomeDone && readAt.Before(t.revokedAt) {
		t.finishedBeforeRevocation = true
	}
}

// closeRunFolder stops the refreshing of the tokens and removes the run's
// folder, once the runner has ended, and then picks up a revocation that only a
// refresh heard of.
func (t *taskRun) closeRunFolder() {
	t.folder.release()
	t.noteRefusedRefresh()
}

// noteRefusedRefresh picks up a revocation that only a refresh of a token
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

// revoke stops refreshing the tokens for good and removes the token files, and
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
	k.removeRevokedTokens()
}

func (k *folderKeeper) removeRevokedTokens() {
	for _, name := range []string{tokenFileName, jiraTokenFileName} {
		if err := k.identity.folder.RemoveToken(name); err != nil {
			k.supervisor.say("task %s: %v", k.taskID, err)
		}
	}
}

// revocation is closed once a refresh of a token is refused because the run's
// credentials were revoked.
func (k *folderKeeper) revocation() <-chan struct{} {
	if k == nil {
		return nil
	}
	return k.revoked
}
