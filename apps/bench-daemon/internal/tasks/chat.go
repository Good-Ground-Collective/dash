package tasks

import (
	"cmp"
	"context"
	"time"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// isChat says whether the task is a chat, which outlives its runners and is
// stopped by silence rather than by a time limit.
func (t *taskRun) isChat() bool { return t.assigned.Kind == chatKind }

// leavesIdle says whether the runner left a chat that can be resumed: it went
// idle on its own, with no result, no stop from the daemon or the owner and its
// credentials still standing.
func (t *taskRun) leavesIdle() bool {
	return t.isChat() && t.idle != nil && t.result == nil && !t.stopping && !t.credentialsRevoked
}

// keepsFolder says whether the task's folder outlives runTask. A research
// task's never does. A chat's, and so a mission's, is removed only once Dash
// has accepted a result that ends the chat for good. Every other way a life can
// end leaves a chat Dash may offer again, whose folder holds its unpushed work:
// it went idle, its lease lapsed, its result never arrived, the daemon is
// stopping, or Dash resumes it despite the result, as endsChat says. A kept
// folder is released when Dash stops listing the chat as open, or else by its
// expiry.
func (t *taskRun) keepsFolder() bool { return t.isChat() && !t.ended }

// endsChat says whether a result Dash accepted ends the chat for good. When
// Dash revoked a chat's credentials, which the bench may not have heard, it
// resumes a chat whose bench only reports that it could not go on: with the
// revocation itself, refused credentials, a Claude token that was refused, or a
// cancel its owner did not ask for.
func (t *taskRun) endsChat(result standards.TaskResultV1Payload) bool {
	if result.Outcome == standards.TaskResultV1PayloadOutcomeCancelled {
		return t.ownerCancelled
	}
	if result.Failure == nil {
		return true
	}
	switch result.Failure.Code {
	case codeCredentialsRevoked, codeCredentials, codeClaudeAuth:
		return false
	}
	return true
}

// keepForResume records a chat's session and totals, as its result carries
// them, as resumable. It is written before the result is reported, so that the
// entry is whole whether or not Dash takes the result. A stopping daemon leaves
// the entry to its next start.
func (t *taskRun) keepForResume(ctx context.Context, result standards.TaskResultV1Payload) {
	if !t.isChat() || t.shutDown {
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

// suspend ends a chat's runner life: the session is written to the ledger and
// only then reported resumable, because Dash refuses everything the bench says
// of the chat after that.
func (t *taskRun) suspend(ctx context.Context) {
	t.addIdleLife()
	t.suspended = true
	t.remember(ctx, sessionResumable)
	t.reportState(ctx, stateResumable)
}

// addIdleLife takes the session and totals of the life the idle line ends. The
// life's cost replaces the chat's, which the Agent SDK keeps cumulative across
// resume, and its turns add to the chat's.
func (t *taskRun) addIdleLife() {
	t.sessionID = cmp.Or(t.idle.SessionID, t.sessionID)
	if t.idle.CostUSD != nil {
		t.costUSD = *t.idle.CostUSD
	}
	t.turns += t.idle.turns()
}

// totalLives makes the payload's cost and turns those of the whole chat: the
// cost is the latest life's, the result's or else the last an idle line
// reported, and the turns are those of the lives before this one and this one.
func (t *taskRun) totalLives(payload *standards.TaskResultV1Payload) {
	if payload.CostUsd == nil && t.costUSD != 0 {
		payload.CostUsd = new(t.costUSD)
	}
	if payload.NumTurns != nil || t.turns != 0 {
		turns := t.turns
		if payload.NumTurns != nil {
			turns += *payload.NumTurns
		}
		payload.NumTurns = &turns
	}
}

// loadTotals picks up the cost, turns and last seq a chat's earlier claims left
// in the ledger, with or without a session: Dash never starts a task's seq
// again, and ignores an update whose seq is not newer. A chat being resumed that
// the ledger does not know, or that it cannot be asked about, has lost the state
// its resume needs: it answers false and the chat is not run.
func (t *taskRun) loadTotals(ctx context.Context) bool {
	if !t.isChat() {
		return true
	}
	resumes := t.assigned.ResumeSessionID != nil
	s := t.supervisor
	entries, err := s.Workspaces.Sessions(context.WithoutCancel(ctx))
	if err != nil {
		s.say("task %s: could not read the chat's earlier lives: %v", t.assigned.TaskID, err)
		return !resumes
	}
	for _, entry := range entries {
		if entry.TaskID == t.assigned.TaskID {
			t.costUSD, t.turns, t.seq = entry.CostUSD, entry.Turns, entry.Seq
			t.recordedSession = entry.SessionID
			return true
		}
	}
	return !resumes
}

// remember writes a chat's session to the workspaces' ledger.
func (t *taskRun) remember(ctx context.Context, state string) {
	if !t.isChat() {
		return
	}
	t.write(ctx, Session{
		ClaimID:   t.assigned.ClaimID,
		SessionID: t.sessionID,
		State:     state,
		At:        t.supervisor.now(),
		CostUSD:   t.costUSD,
		Turns:     t.turns,
	})
}

// rememberClaim writes the claim a chat is now held under to the ledger entry
// it already has, resumed or not, so a daemon that stops before the runner
// starts still finds the chat under the claim Dash holds.
func (t *taskRun) rememberClaim(ctx context.Context) {
	if !t.isChat() {
		return
	}
	t.write(ctx, Session{ClaimID: t.assigned.ClaimID, At: t.supervisor.now()})
}

// rememberSeq writes the last seq sent for a chat to the ledger, so a later
// life or daemon continues from it. Only the seq changes.
func (t *taskRun) rememberSeq(ctx context.Context) {
	if !t.isChat() {
		return
	}
	t.write(ctx, Session{Seq: t.seq})
}

func (t *taskRun) write(ctx context.Context, session Session) {
	s := t.supervisor
	if err := s.Workspaces.Remember(context.WithoutCancel(ctx), t.assigned.TaskID, session); err != nil {
		s.say("task %s: could not record the session: %v", t.assigned.TaskID, err)
	}
}

// noteOutput starts or restarts a chat's silence limit, because its runner
// wrote a line or has just started. The limit is for an agent that works
// without writing, so while the runner waits on a permission prompt, from
// permission.waiting to permission.settled, the limit becomes the runner's own
// permission timeout plus the cancel grace, which a prompt that settles never
// reaches and a runner that never settles it does. The silence limit applies
// again on the settled line. A mission has no silence limit once its runner has
// started, since one that is paused, or waiting on background work, writes
// nothing for as long as that lasts. A stopping task keeps the limit it has.
func (t *taskRun) noteOutput(limit *time.Timer, line any) {
	if !t.isChat() || t.stopping {
		return
	}
	switch line.(type) {
	case permissionWaitingLine:
		t.waitingOnPermission = true
	case permissionSettledLine:
		t.waitingOnPermission = false
	}
	if t.waitingOnPermission {
		limit.Reset(t.permissionWait() + t.supervisor.cancelGrace())
		return
	}
	if t.assigned.Mission != nil {
		limit.Stop()
		return
	}
	limit.Reset(t.silenceLimit())
}
