package tasks

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/redact"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	maxFailureUnits   = 2000
	stateRunning      = "running"
	stateWaiting      = "waiting-on-you"
	stateResumable    = "resumable"
	reasonOwner       = "owner"
	reasonLeaseLost   = "lease_lost"
	reasonShutdown    = "shutdown"
	codeRunnerError   = "runner_error"
	codeTimeLimit     = "time_limit"
	codeSilenceLimit  = "silence_limit"
	codeUnknownKind   = "unknown_kind"
	codeToolchain     = "toolchain_missing"
	codeNoClone       = "no_clone"
	codeChatStateLost = "chat_state_lost"
	codeCredentials   = "credentials_unavailable"
	codeClaudeAuth    = "claude_auth_failed"
	outcomeDone       = "done"
	outcomeCancelled  = "cancelled"
	outcomeTimedOut   = "timed_out"

	messageTimeLimit     = "the task ran past its time limit"
	messageSilenceLimit  = "the chat's runner wrote nothing for longer than its silence limit"
	messageChatStateLost = "this bench no longer holds the chat's session, so the chat cannot be resumed"
)

// taskRun is one claimed task's life: from its claim to its result.
type taskRun struct {
	supervisor *Supervisor
	assigned   standards.TaskAssignedV1Payload
	startedAt  time.Time

	seq       int
	unsent    *unsentUpdate
	sessionID string
	artifact  *artifactLine
	result    *resultLine

	// state and questionID are where the task stood at the last update.
	state      string
	questionID *string
	// rateLimit is the latest reading Dash has not answered an update with.
	rateLimit *standards.TaskUpdateV1PayloadRateLimit
	// secrets masks fetched credentials in what the bench reports: this runner
	// life's and, with a Masker, every one fetched before it, since a resumed
	// chat's session still holds what earlier lives were given.
	// streamed does the same for the text that arrives in deltas.
	secrets  redact.Replacer
	streamed redact.Stream
	// folder keeps the run's folder, and the GitHub token in it current, and
	// masks each new token.
	folder *folderKeeper

	// stateRoots are the run's own state folders, nil while it uses the
	// bench-wide ones. recordedSession is the session the ledger held for a
	// chat when it was claimed.
	stateRoots      *runstate.State
	recordedSession string
	// refusedSession says a session a boxed run named was refused, which is
	// said once.
	refusedSession bool

	// relay carries a chat's messages and text while its runner lives. A
	// research task has none.
	relay *chatRelay

	abort          context.CancelFunc
	stopping       bool
	killTimer      *time.Timer
	ownerCancelled bool
	leaseLost      bool
	timedOut       bool
	silent         bool
	shutDown       bool
	// credentialsRevoked says Dash revoked the run's credentials, and
	// finishedBeforeRevocation that the runner had finished by then.
	credentialsRevoked       bool
	finishedBeforeRevocation bool
	// revokedAt is when the daemon heard of the revocation.
	revokedAt time.Time

	idle      *idleLine
	suspended bool

	// started says this claim's runner was started, and ended that Dash accepted
	// a result that ends the task for good.
	started bool
	ended   bool

	// restriction is what the runner still has to confirm it applied.
	restriction restrictionCheck

	// waitingOnPermission says the runner waits on a permission prompt, so the
	// chat's silence limit is stopped.
	waitingOnPermission bool

	// costUSD is the cost the latest runner life of a chat reported, which the
	// Agent SDK makes cumulative across resume. turns total every life that has
	// ended.
	costUSD float64
	turns   int
}

// unsentUpdate is the latest state Dash has not yet been told, because the call
// that carried it failed. The next renewal sends it again.
type unsentUpdate struct {
	state      string
	questionID *string
}

// runTask runs one claimed task to its end and reports it, unless the lease was
// lost or the daemon is stopping, when it reports nothing. A chat whose runner
// leaves idle does not end: it is reported resumable and keeps its folder, and
// runTask returns, which gives the slot back. Any other chat that Dash may
// offer again, as keepsFolder says, keeps its folder too, recorded as
// resumable. A daemon that stops while the runner lives leaves that record to
// its next start. A folder that could not be released is recorded as resumable
// too, so that a later clean-up tries again.
func (s *Supervisor) runTask(ctx context.Context, assigned standards.TaskAssignedV1) {
	run := &taskRun{supervisor: s, assigned: assigned.Payload, startedAt: s.now()}
	s.say("task %s: claimed", run.assigned.TaskID)

	if run.assigned.Kind != researchKind && run.assigned.Kind != chatKind {
		run.fail(ctx, codeUnknownKind, fmt.Sprintf("this bench does not run %q tasks", run.assigned.Kind))
		return
	}

	if run.isChat() && run.assigned.ResumeSessionID != nil {
		run.sessionID = *run.assigned.ResumeSessionID
	}
	if !run.loadTotals(ctx) {
		run.fail(ctx, codeChatStateLost, messageChatStateLost)
		return
	}
	run.rememberClaim(ctx)

	renewal := time.NewTicker(s.leaseEvery())
	defer renewal.Stop()

	limit := run.newLimitTimer()
	defer limit.Stop()

	prepared := run.prepare(ctx, assigned, renewal, limit)
	if prepared.holdsFolder {
		defer func() {
			switch {
			case !run.keepsFolder():
				if err := s.Workspaces.Release(context.WithoutCancel(ctx), run.assigned.TaskID); err != nil {
					s.say("task %s: %v", run.assigned.TaskID, err)
					run.remember(ctx, sessionResumable)
				}
			case !run.started:
				run.remember(ctx, sessionResumable)
			}
		}()
	}
	if prepared.stack != nil {
		defer s.releaseStack(ctx, run.assigned.TaskID, prepared.stack)
	}
	run.secrets = s.Masker.Protect(prepared.identity.secrets())
	run.streamed = run.secrets.Stream()
	if prepared.err != nil {
		s.say("task %s: not started: %s", run.assigned.TaskID, run.secrets.Redact(prepared.err.Error()))
	}
	run.leaseLost = run.leaseLost || errors.Is(prepared.err, dash.ErrTaskLeaseLost)
	run.credentialsRevoked = run.credentialsRevoked || errors.Is(prepared.err, dash.ErrCredentialsRevoked)
	if run.leaseLost || run.shutDown {
		s.say("task %s: stopped before the runner started, nothing reported", run.assigned.TaskID)
		return
	}
	if run.ownerCancelled {
		run.report(ctx, run.resultPayload(standards.TaskResultV1PayloadOutcomeCancelled, nil))
		return
	}
	if run.credentialsRevoked {
		run.remember(ctx, sessionResumable)
		run.fail(ctx, codeCredentialsRevoked, messageCredentialsRevoked)
		return
	}
	if run.timedOut {
		run.fail(ctx, codeTimeLimit, messageTimeLimit)
		return
	}
	if run.silent {
		run.fail(ctx, codeSilenceLimit, messageSilenceLimit)
		return
	}
	if prepared.err != nil {
		run.fail(ctx, prepared.code, cmp.Or(prepared.message, prepared.err.Error()))
		return
	}

	environment, dir, identity := prepared.environment, prepared.dir, prepared.identity
	folder, err := s.openRunFolder(run.assigned, environment.AgenticStateDir, identity)
	if err != nil {
		run.fail(ctx, codeRunnerError, err.Error())
		return
	}
	run.folder = folder
	defer run.folder.release()

	mission, err := newMissionRun(run.assigned, environment)
	if err != nil {
		run.folder.release()
		run.fail(ctx, codeRunnerError, err.Error())
		return
	}
	defer s.releaseMission(run.assigned.TaskID, mission)

	own, err := run.openStateRoots(ctx, environment)
	if err != nil {
		run.folder.release()
		run.fail(ctx, codeRunnerError, err.Error())
		return
	}
	requests := run.serveServiceRequests(ctx, own.AgenticStateDir, prepared.stack)
	defer requests.Close()
	env := s.runnerEnvironment(own, run.assigned.TaskID, identity, mission)
	runner, err := startChild(ctx, prepared.node, prepared.script, dir, env, run.secrets)
	if err != nil {
		run.folder.release()
		run.fail(ctx, codeRunnerError, err.Error())
		return
	}
	run.started = true
	run.folder.start(ctx)

	if prepared.holdsFolder {
		run.remember(ctx, sessionRunning)
		s.recordRunner(ctx, run.assigned.TaskID, runner)
	}
	if err := runner.sendStart(run.startLine(dir, environment.ClaudePath, identity.agent).restricted(identity.restriction)); err != nil {
		s.say("task %s: %v", run.assigned.TaskID, err)
	}
	run.awaitRestriction(identity.restriction, func() {
		if run.isChat() {
			run.relay = newChatRelay(s, run.assigned.TaskID, run.assigned.ClaimID, runner)
			run.relay.start(ctx)
		}
	})
	run.noteOutput(limit, nil)
	run.supervise(ctx, runner, renewal, limit)
	requests.Stop()
	if err := runner.wait(); err != nil {
		s.say("task %s: stop what the runner left running: %v", run.assigned.TaskID, err)
	}
	run.closeRunFolder()
	run.adoptRefreshedMasking()
	runner.stderr.secrets = run.secrets
	run.relay.finish(ctx)
	if err := run.maskWaiting(own.AgenticStateDir); err != nil {
		s.say("task %s: mask what the run left in the mailbox: %v", run.assigned.TaskID, err)
	}

	if run.leavesIdle() {
		run.suspend(ctx)
		return
	}
	if run.result == nil && run.idle != nil {
		run.addIdleLife()
	}
	result := run.outcome(runner)
	run.keepForResume(ctx, result)

	if run.leaseLost || run.shutDown {
		s.say("task %s: stopped, nothing reported", run.assigned.TaskID)
		return
	}
	run.report(ctx, result)
}

// recordRunner tells the workspaces which process is the task's runner, so a
// daemon that starts after this one died can stop it. A runner that cannot be
// recorded still runs, and is not stopped by that daemon.
func (s *Supervisor) recordRunner(ctx context.Context, taskID string, runner *child) {
	process, err := NewRunnerProcess(runner.pid())
	if err == nil {
		err = s.Workspaces.Started(context.WithoutCancel(ctx), taskID, process)
	}
	if err != nil {
		s.say("task %s: could not record the runner for the next start: %v", taskID, err)
	}
}
