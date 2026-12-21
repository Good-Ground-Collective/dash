// Package tasks runs the research tasks Dash queues for this bench: it claims
// them, starts one runner process per task, keeps each task's lease alive,
// enforces its limits and reports how it went.
package tasks

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backoff"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

// NotPermittedReason is what the bench tells its owner when Dash refuses its
// task calls.
const NotPermittedReason = "Paired without the task permission"

const (
	researchKind = "research"
	maxRunning   = 2

	defaultPollEvery      = 10 * time.Second
	defaultRefusedPoll    = 10 * time.Minute
	defaultLeaseEvery     = 30 * time.Second
	defaultTimeLimit      = 30 * time.Minute
	defaultLimitGrace     = 30 * time.Second
	defaultCancelGrace    = 10 * time.Second
	defaultPermissionWait = 15 * time.Minute
	defaultResultRetry    = 2 * time.Second
	maxBackoff            = 5 * time.Minute
	callTimeout           = 20 * time.Second
	resultAttempts        = 5
)

// Supervisor asks Dash for research tasks while the bench has a free slot,
// claims them and runs each in a runner process of its own, at most two at a
// time.
type Supervisor struct {
	Link       Link
	Runner     RunnerSource
	Workspaces Workspaces
	Env        EnvSource

	// Out receives a line when asking Dash starts failing and when it recovers,
	// and for each task. Nil discards them.
	Out io.Writer

	// Clock is the current time. Nil means time.Now.
	Clock func() time.Time

	// Environ answers the daemon's environment, which each runner inherits. Nil
	// means os.Environ.
	Environ func() []string

	// PollEvery is the time between asking Dash for tasks. Zero means 10 seconds.
	PollEvery time.Duration

	// RefusedPoll is the time between asking again after Dash refuses the bench's
	// key or task permission. Zero means 10 minutes.
	RefusedPoll time.Duration

	// LeaseEvery is the time between lease renewals. Zero means 30 seconds.
	LeaseEvery time.Duration

	// TimeLimit is how long a task may run, waiting included. Zero means 30
	// minutes.
	TimeLimit time.Duration

	// LimitGrace is how long past TimeLimit the runner has to stop on its own
	// before the daemon stops it. Zero means 30 seconds.
	LimitGrace time.Duration

	// CancelGrace is how long a runner has to stop after a cancel line before its
	// process group is killed. Zero means 10 seconds.
	CancelGrace time.Duration

	// PermissionWait is how long the runner lets one permission prompt wait. Zero
	// means 15 minutes.
	PermissionWait time.Duration

	// ResultRetry is the time between attempts to deliver a result. Zero means 2
	// seconds.
	ResultRetry time.Duration

	mu         sync.Mutex
	running    int
	reason     string
	outputLock sync.Mutex
}

// Run asks Dash for tasks until ctx ends, then stops the runners still going
// without reporting them, and waits for them. It never stops for trouble with
// Dash: a bench paired without the task permission, or whose key Dash refuses,
// asks again every ten minutes, in case it is paired again.
func (s *Supervisor) Run(ctx context.Context) {
	var tasks sync.WaitGroup
	defer tasks.Wait()

	failures := 0
	refused := false
	for {
		wait := s.pollEvery()

		switch err := s.poll(ctx, &tasks); {
		case ctx.Err() != nil:
			return
		case errors.Is(err, dash.ErrTasksNotPermitted):
			if !refused {
				s.say("Dash does not let this bench run tasks, asking again later: %v", err)
			}
			s.setReason(NotPermittedReason)
			refused = true
			failures = 0
			wait = s.refusedPoll()
		case errors.Is(err, dash.ErrKeyRejected):
			if !refused {
				s.say("Dash refused this bench's key for tasks, asking again later: %v", err)
			}
			refused = true
			failures = 0
			wait = s.refusedPoll()
		case err != nil:
			if failures == 0 {
				s.say("could not ask Dash for tasks, will try again: %v", err)
			}
			failures++
			wait = backoff.Delay(failures, s.pollEvery(), maxBackoff)
		default:
			if failures > 0 || refused {
				s.say("tasks are reaching Dash again")
			}
			s.setReason("")
			failures = 0
			refused = false
		}

		if !sleep(ctx, wait) {
			return
		}
	}
}

// Reason is a sentence for the bench's owner saying why the bench cannot run
// tasks because of Dash, or empty when nothing is wrong.
func (s *Supervisor) Reason() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.reason
}

// poll fetches the offers and claims them while slots are free, starting a
// runner for each task it claims.
func (s *Supervisor) poll(ctx context.Context, tasks *sync.WaitGroup) error {
	if !s.hasFreeSlot() {
		return nil
	}

	offers, err := s.Link.FetchTasks(ctx)
	if err != nil {
		return err
	}

	for _, offer := range offers.Offers {
		if !s.reserveSlot() {
			break
		}
		assigned, err := s.Link.ClaimTask(ctx, offer.TaskID)
		if errors.Is(err, dash.ErrTaskNotClaimable) {
			s.releaseSlot()
			continue
		}
		if err != nil {
			s.releaseSlot()
			return fmt.Errorf("claim task %s: %w", offer.TaskID, err)
		}

		tasks.Go(func() {
			defer s.releaseSlot()
			s.runTask(ctx, assigned)
		})
	}
	return nil
}

func (s *Supervisor) hasFreeSlot() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.running < maxRunning
}

func (s *Supervisor) reserveSlot() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.running >= maxRunning {
		return false
	}
	s.running++
	return true
}

func (s *Supervisor) releaseSlot() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.running--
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

func (s *Supervisor) environ() []string {
	if s.Environ == nil {
		return os.Environ()
	}
	return s.Environ()
}

func (s *Supervisor) pollEvery() time.Duration { return orDefault(s.PollEvery, defaultPollEvery) }
func (s *Supervisor) refusedPoll() time.Duration {
	return orDefault(s.RefusedPoll, defaultRefusedPoll)
}
func (s *Supervisor) leaseEvery() time.Duration { return orDefault(s.LeaseEvery, defaultLeaseEvery) }
func (s *Supervisor) timeLimit() time.Duration  { return orDefault(s.TimeLimit, defaultTimeLimit) }
func (s *Supervisor) limitGrace() time.Duration { return orDefault(s.LimitGrace, defaultLimitGrace) }
func (s *Supervisor) cancelGrace() time.Duration {
	return orDefault(s.CancelGrace, defaultCancelGrace)
}
func (s *Supervisor) permissionWait() time.Duration {
	return orDefault(s.PermissionWait, defaultPermissionWait)
}
func (s *Supervisor) resultRetry() time.Duration {
	return orDefault(s.ResultRetry, defaultResultRetry)
}

func orDefault(value, fallback time.Duration) time.Duration {
	if value == 0 {
		return fallback
	}
	return value
}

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
