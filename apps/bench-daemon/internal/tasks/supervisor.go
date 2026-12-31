// Package tasks runs the research tasks Dash queues for this bench: it claims
// them, starts one runner process per task, keeps each task's lease alive,
// enforces its limits and reports how it went.
package tasks

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backoff"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
)

// NotPermittedReason is what the bench tells its owner when Dash refuses its
// task calls.
const NotPermittedReason = "Paired without the task permission"

const (
	researchKind = "research"
	chatKind     = "chat"

	defaultPollEvery      = 10 * time.Second
	defaultRefusedPoll    = 10 * time.Minute
	defaultLeaseEvery     = 30 * time.Second
	defaultTimeLimit      = 30 * time.Minute
	defaultLimitGrace     = 30 * time.Second
	defaultCancelGrace    = 10 * time.Second
	defaultPermissionWait = 15 * time.Minute
	defaultResultRetry    = 2 * time.Second
	defaultCredentials    = 4 * time.Second
	maxBackoff            = 5 * time.Minute
	callTimeout           = 20 * time.Second
	resultAttempts        = 5
	pruneEvery            = time.Hour
)

// Supervisor asks Dash for research tasks and chats while the bench has a free
// slot, claims them and runs each in a runner process of its own, holding no
// more slots than Dash says the bench has. A chat that goes idle gives its slots
// back and keeps its folder, and a runner starts again when Dash offers the chat again.
type Supervisor struct {
	Link       Link
	Runner     RunnerSource
	Workspaces Workspaces
	Env        EnvSource

	// States gives each run mailbox and hooks state folders of its own. A
	// Supervisor without it runs nothing.
	States *runstate.Store

	// Stacks builds the stack each task runs in. Nil builds none.
	Stacks Stacks

	// Boxing runs each task in a container, on a stack Stacks builds. Nil runs
	// every task on this machine.
	Boxing *Boxing

	// Plugins says which plugins an agent's run, and a restricted one, has to
	// turn off.
	Plugins PluginLister

	// ClaudeSettings says whether the bench's Claude settings keep it from
	// taking tasks. Nil means they are not looked at.
	ClaudeSettings ClaimBlocker

	// GitVersion says whether the git a run would use keeps the bench from
	// taking tasks. Nil means it is not looked at.
	GitVersion ClaimBlocker

	// Sandbox says whether the lack of a container runtime keeps the bench from
	// taking tasks. Nil means it is not looked at.
	Sandbox ClaimBlocker

	// CredentialsRetry is the first wait before asking again for a run's
	// credentials while Dash is out of reach, which doubles with each try. Zero
	// means 4 seconds, with which the waits add up to a minute at most. Each try
	// may take 20 seconds more, so all of them can take nearly three minutes.
	CredentialsRetry time.Duration

	// Masker is told the credentials each run is given, and keeps them out
	// of what the run leaves in the mailbox. Whatever sends the bench's mailbox
	// and heartbeats shares it. Nil masks neither.
	Masker *mailbox.Masker

	// Out receives a line when asking Dash starts failing and when it recovers,
	// and for each task. Nil discards them.
	Out io.Writer

	// Clock is the current time. Nil means time.Now.
	Clock func() time.Time

	// LimitTimer starts the timer that ends a task once the duration has passed.
	// Nil means time.NewTimer.
	LimitTimer func(time.Duration) *time.Timer

	// Environ answers the daemon's environment, which each runner inherits. Nil
	// means os.Environ.
	Environ func() []string

	// TokenCheckEvery is the time between looking at whether a run's GitHub token
	// is about to expire. Zero means 30 seconds.
	TokenCheckEvery time.Duration

	// SweepRetry is the time between tries at removing what an earlier daemon
	// left, while the engine does not let it be done. Zero means a minute.
	SweepRetry time.Duration

	// PollEvery is the time between asking Dash for tasks. Zero means 10 seconds.
	PollEvery time.Duration

	// RefusedPoll is the time between asking again after Dash refuses the bench's
	// key or task permission. Zero means 10 minutes.
	RefusedPoll time.Duration

	// LeaseEvery is the time between lease renewals. Zero means 30 seconds.
	LeaseEvery time.Duration

	// TimeLimit is how long a research task may run, waiting included, in place
	// of the task's own maxRunSeconds. Zero means the task's limit, or 30 minutes
	// when it names none. A chat without a silence limit of its own may write
	// nothing for this long.
	TimeLimit time.Duration

	// LimitGrace is how long past TimeLimit the runner has to stop on its own
	// before the daemon stops it. Zero means 30 seconds.
	LimitGrace time.Duration

	// CancelGrace is how long a runner has to stop after a cancel line before its
	// process group is killed. Zero means 10 seconds.
	CancelGrace time.Duration

	// PermissionWait is how long the runner lets one permission prompt wait, in
	// place of the task's own limit. Zero means the task's limit, or 15 minutes
	// when it names none.
	PermissionWait time.Duration

	// RestrictionWait is how long a restricted run's runner has to confirm the
	// restriction. Zero means one minute.
	RestrictionWait time.Duration

	// ResultRetry is the time between attempts to deliver a result, and a chat's
	// transcript lines. Zero means 2 seconds.
	ResultRetry time.Duration

	// MessagePoll is the time between asking Dash for a chat's messages while its
	// runner lives. Zero means 2 seconds.
	MessagePoll time.Duration

	// Busy counts the slots the running tasks hold. Nil means the Supervisor counts its own.
	Busy *Busy

	mu         sync.Mutex
	reason     string
	outputLock sync.Mutex
	own        Busy
	swept      bool
	// blocked says something about the bench kept the last poll from claiming,
	// read and written by Run's loop alone.
	blocked       bool
	blockedReason string
	prunedAt      time.Time
	// capacity is the latest Dash offered, read and written by Run's loop alone.
	capacity *int
	// releaseFailed is when a closed chat's folder last could not be released.
	releaseFailed map[string]time.Time
	running       map[string]struct{}
	// boxedRemovals is what is known of the containers of boxed runs that are
	// not yet seen to be gone, and removals the attempts under way.
	boxedRemovals map[string]*boxedRemoval
	// chats are the boxed chats to save and remove. removals counts the work on
	// them too.
	chats    chatClearing
	removals sync.WaitGroup

	// cleaned says the folders an earlier daemon left have had their turn, and
	// kept are the chats there were at the start. keeping is the clean-up of the container engine.
	cleaned bool
	kept    map[string]LedgerEntry
	keeping housekeeping
}

// Clone answers a new Supervisor with the same connections and settings and
// none of the running state, so a template can be started more than once.
func (s *Supervisor) Clone() *Supervisor {
	return &Supervisor{
		TokenCheckEvery:  s.TokenCheckEvery,
		Link:             s.Link,
		Runner:           s.Runner,
		Workspaces:       s.Workspaces,
		Env:              s.Env,
		States:           s.States,
		Stacks:           s.Stacks,
		Boxing:           s.Boxing,
		Plugins:          s.Plugins,
		ClaudeSettings:   s.ClaudeSettings,
		GitVersion:       s.GitVersion,
		Sandbox:          s.Sandbox,
		CredentialsRetry: s.CredentialsRetry,
		Masker:           s.Masker,
		Out:              s.Out,
		Clock:            s.Clock,
		LimitTimer:       s.LimitTimer,
		Environ:          s.Environ,
		PollEvery:        s.PollEvery,
		SweepRetry:       s.SweepRetry,
		RefusedPoll:      s.RefusedPoll,
		LeaseEvery:       s.LeaseEvery,
		TimeLimit:        s.TimeLimit,
		LimitGrace:       s.LimitGrace,
		CancelGrace:      s.CancelGrace,
		PermissionWait:   s.PermissionWait,
		RestrictionWait:  s.RestrictionWait,
		ResultRetry:      s.ResultRetry,
		MessagePoll:      s.MessagePoll,
		Busy:             s.Busy,
	}
}

func (s *Supervisor) slots() *Busy {
	if s.Busy != nil {
		return s.Busy
	}
	return &s.own
}

// Run asks Dash for tasks until ctx ends, then stops the runners still going
// without reporting them, and waits for them. It never stops for trouble with
// Dash: a bench paired without the task permission, or whose key Dash refuses,
// asks again every ten minutes, in case it is paired again.
func (s *Supervisor) Run(ctx context.Context) {
	var tasks sync.WaitGroup
	defer s.removals.Wait()
	defer tasks.Wait()
	tasks.Go(func() { s.keepSeeingClones(ctx) })
	if s.Boxing != nil {
		tasks.Go(func() { s.keepBaseImage(ctx) })
	}

	s.cleanUpBeforePolling(ctx)

	var state askState
	for ctx.Err() == nil {
		wait := s.pollEvery()

		switch err := s.poll(ctx, &tasks); {
		case ctx.Err() != nil:
			return
		case errors.Is(err, dash.ErrTasksNotPermitted):
			s.setReason(NotPermittedReason)
			wait = s.noteRefusal(&state, "Dash does not let this bench run tasks, asking again later", err)
		case errors.Is(err, dash.ErrKeyRejected):
			wait = s.noteRefusal(&state, "Dash refused this bench's key for tasks, asking again later", err)
		case err != nil:
			wait = s.noteFailure(&state, err)
		default:
			s.noteRecovery(&state)
		}

		s.pruneWhenDue(ctx)
		s.clearWaiting(ctx)
		s.settleRunStates(ctx)
		s.tidy(ctx, &tasks)

		if !sleep(ctx, wait) {
			return
		}
	}
}

// pruneWhenDue frees the folders of resumable chats nobody resumed for
// resumeWindow, at most once in pruneEvery and only after the startup sweep.
// A resumable chat holds no lease, so Dash cannot tell the bench it was closed
// or cancelled in a renewal; releaseClosedChats does that from the chats Dash
// lists, and expiry is the release for a Dash that lists none. A chat being run
// is left alone.
func (s *Supervisor) pruneWhenDue(ctx context.Context) {
	if !s.swept {
		return
	}
	now := s.now()
	if s.prunedAt.IsZero() {
		s.prunedAt = now
		return
	}
	if now.Sub(s.prunedAt) < pruneEvery {
		return
	}
	s.prunedAt = now
	s.pruneExpiredChats(ctx)
}

// markRunning notes that a task is being claimed or run, so that no clean-up
// touches it, and answers a function that notes it is not. It refuses a task
// that is being run or cleared.
func (s *Supervisor) markRunning(taskID string) (done func(), marked bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.isBusy(taskID) {
		return nil, false
	}
	if s.running == nil {
		s.running = map[string]struct{}{}
	}
	s.running[taskID] = struct{}{}
	return func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		delete(s.running, taskID)
	}, true
}

func (s *Supervisor) noteClaimed(taskID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.keeping.claimed == nil {
		s.keeping.claimed = map[string]bool{}
	}
	s.keeping.claimed[taskID] = true
}

// isRunning says whether the task is being run, or its containers or folder are
// being removed, so that nothing starts one that the removal would take away.
func (s *Supervisor) isRunning(taskID string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.isBusy(taskID)
}

// isBusy is isRunning for a caller that holds mu.
func (s *Supervisor) isBusy(taskID string) bool {
	_, running := s.running[taskID]
	running = running || s.keeping.clearing[taskID]
	removal := s.boxedRemovals[taskID]
	return running || removal != nil && removal.underWay
}

// askState is how asking Dash for tasks has gone so far, to log only changes.
type askState struct {
	failures int
	refused  bool
}

// noteRefusal logs the first refusal in a row and answers how long to wait
// before asking again.
func (s *Supervisor) noteRefusal(state *askState, message string, err error) time.Duration {
	if !state.refused {
		s.say("%s: %v", message, err)
	}
	state.refused = true
	state.failures = 0
	return s.refusedPoll()
}

// noteFailure logs the first failure in a row and answers how long to wait
// before asking again.
func (s *Supervisor) noteFailure(state *askState, err error) time.Duration {
	if state.failures == 0 {
		s.say("could not ask Dash for tasks, will try again: %v", err)
	}
	state.failures++
	return backoff.Delay(state.failures, s.pollEvery(), maxBackoff)
}

// noteRecovery logs that Dash answered again after trouble and clears the
// reason the bench could not run tasks.
func (s *Supervisor) noteRecovery(state *askState) {
	if state.failures > 0 || state.refused {
		s.say("tasks are reaching Dash again")
	}
	s.setReason("")
	*state = askState{}
}

// Reason is a sentence for the bench's owner saying why the bench takes no
// tasks, because of its Claude settings, its git, its container runtime or else
// because of Dash, or empty when nothing is wrong.
func (s *Supervisor) Reason(ctx context.Context) string {
	if reason, blocked := s.claimBlocker(ctx); blocked {
		return reason
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.reason
}

// poll fetches the offers, releases the folders of chats Dash no longer lists,
// and claims the offers while slots are free, starting a runner for each task it
// claims. It asks even when no slot is free, since a closed chat's folder is
// released whether or not the bench has room, and Dash offers no task to a bench
// that has none. It claims nothing while the bench's Claude settings, git or
// container runtime keep it from taking tasks. A task offered again while an
// earlier life of it is still running here is left for a later poll, so that
// the two never share its folder or ledger entry.
func (s *Supervisor) poll(ctx context.Context, tasks *sync.WaitGroup) error {
	s.checkBlockers(ctx)
	offers, err := s.Link.FetchTasks(ctx)
	if err != nil {
		return err
	}
	s.capacity = offers.Capacity
	if !s.swept {
		s.reportLeftTasks(ctx, offers.Held)
		s.swept = true
		return nil
	}
	s.releaseClosedChats(ctx, offers.Chats)
	if s.blocked || !s.hasFreeSlot() {
		return nil
	}

	for _, offer := range offers.Offers {
		finished, free := s.markRunning(offer.TaskID)
		if !free {
			continue
		}
		if !s.reserveSlot() {
			finished()
			break
		}
		assigned, err := s.Link.ClaimTask(ctx, offer.TaskID)
		if errors.Is(err, dash.ErrTaskNotClaimable) {
			finished()
			s.releaseSlot()
			continue
		}
		if err != nil {
			finished()
			s.releaseSlot()
			return fmt.Errorf("claim task %s: %w", offer.TaskID, err)
		}

		s.noteClaimed(assigned.Payload.TaskID)
		release := s.holdSlots(assigned.Payload)
		tasks.Go(func() {
			defer release()
			defer finished()
			s.runTask(ctx, assigned)
			s.settleRunState(ctx, assigned.Payload.TaskID)
		})
	}
	return nil
}

// claimBlocker answers the first thing about the bench that keeps it from
// taking tasks. Offers do not say whether a task asks to run outside a
// container, so the lack of the base image holds every claim back.
func (s *Supervisor) claimBlocker(ctx context.Context) (reason string, blocked bool) {
	for _, blocker := range []ClaimBlocker{s.ClaudeSettings, s.GitVersion, s.Sandbox} {
		if blocker == nil {
			continue
		}
		if reason, blocked := blocker.Blocker(ctx); blocked {
			return reason, true
		}
	}
	if s.Boxing != nil {
		return s.Boxing.Images.BaseBlocker(ctx)
	}
	return "", false
}

// checkBlockers notes whether the bench is kept from taking tasks, and logs when
// that changes.
func (s *Supervisor) checkBlockers(ctx context.Context) {
	reason, blocked := s.claimBlocker(ctx)
	switch {
	case ctx.Err() != nil:
		return
	case blocked && (!s.blocked || reason != s.blockedReason):
		s.say("%s", reason)
	case !blocked && s.blocked:
		s.say("this bench can take tasks again")
	}
	s.blocked, s.blockedReason = blocked, reason
}

func (s *Supervisor) setReason(reason string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.reason = reason
}

func (s *Supervisor) say(format string, args ...any) {
	if s.Out == nil {
		return
	}
	s.outputLock.Lock()
	defer s.outputLock.Unlock()
	_, _ = fmt.Fprintf(s.Out, format+"\n", args...)
}

func (s *Supervisor) now() time.Time {
	if s.Clock == nil {
		return time.Now()
	}
	return s.Clock()
}

func (s *Supervisor) limitTimer(d time.Duration) *time.Timer {
	if s.LimitTimer == nil {
		return time.NewTimer(d)
	}
	return s.LimitTimer(d)
}

func (s *Supervisor) environ() []string {
	if s.Environ == nil {
		return os.Environ()
	}
	return s.Environ()
}

func (s *Supervisor) pollEvery() time.Duration { return cmp.Or(s.PollEvery, defaultPollEvery) }

func (s *Supervisor) refusedPoll() time.Duration {
	return cmp.Or(s.RefusedPoll, defaultRefusedPoll)
}

func (s *Supervisor) tokenCheckEvery() time.Duration {
	return cmp.Or(s.TokenCheckEvery, defaultTokenCheckEvery)
}

func (s *Supervisor) leaseEvery() time.Duration { return cmp.Or(s.LeaseEvery, defaultLeaseEvery) }

func (s *Supervisor) timeLimit() time.Duration { return cmp.Or(s.TimeLimit, defaultTimeLimit) }

func (s *Supervisor) limitGrace() time.Duration { return cmp.Or(s.LimitGrace, defaultLimitGrace) }

func (s *Supervisor) cancelGrace() time.Duration {
	return cmp.Or(s.CancelGrace, defaultCancelGrace)
}

func (s *Supervisor) messagePoll() time.Duration {
	return cmp.Or(s.MessagePoll, defaultMessagePoll)
}

func (s *Supervisor) credentialsRetry() time.Duration {
	return cmp.Or(s.CredentialsRetry, defaultCredentials)
}

func (s *Supervisor) resultRetry() time.Duration {
	return cmp.Or(s.ResultRetry, defaultResultRetry)
}

func (s *Supervisor) sweepRetry() time.Duration { return cmp.Or(s.SweepRetry, defaultSweepRetry) }

func sleep(ctx context.Context, d time.Duration) bool {
	timer := time.NewTimer(d)
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return false
	case <-timer.C:
		return true
	}
}
