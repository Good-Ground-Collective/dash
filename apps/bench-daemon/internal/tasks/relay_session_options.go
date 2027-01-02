package tasks

import (
	"context"
	"errors"
	"sync"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

// maxCurrentModelBytes is the longest model in use Dash takes. Dash counts
// characters, of which a text never has more than it has bytes.
const maxCurrentModelBytes = 256

// sessionOptionsSender tells Dash what a chat's session offers and the model it
// is using, from a goroutine of its own. Every report replaces the one before,
// so only the newest waits, and it is sent again until Dash takes or refuses it.
// Once the relay finishes it gives up after as many attempts as a result gets.
// A Dash without the route is not asked again by this sender.
type sessionOptionsSender struct {
	relay *chatRelay
	wake  chan struct{}

	mu sync.Mutex
	// lists is nil until the runner has listed them, before which nothing is
	// sent.
	lists   *sessionOptionsLine
	model   string
	waiting *dash.SessionOptions
}

// setLists takes the lists the runner printed.
func (s *sessionOptionsSender) setLists(lists sessionOptionsLine) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.lists = &lists
	s.queue()
}

// setModel takes the model a session line named. An empty one says nothing.
func (s *sessionOptionsSender) setModel(model string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if model == "" || model == s.model {
		return
	}
	s.model = model
	s.queue()
}

// queue replaces the waiting report with the latest. The caller holds the lock.
func (s *sessionOptionsSender) queue() {
	if s.lists == nil {
		return
	}
	report := &dash.SessionOptions{Models: s.lists.Models, Commands: s.lists.Commands}
	if model := s.model; model != "" && len(model) <= maxCurrentModelBytes {
		report.CurrentModel = &model
	}
	s.waiting = report

	select {
	case s.wake <- struct{}{}:
	default:
	}
}

// newest is the report to send next, nil when none waits.
func (s *sessionOptionsSender) newest() *dash.SessionOptions {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.waiting
}

// settle drops the report, unless a newer one has replaced it.
func (s *sessionOptionsSender) settle(report *dash.SessionOptions) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.waiting == report {
		s.waiting = nil
	}
}

// run sends the reports as they come, until the relay has finished and none
// waits, the claim is lost, Dash has no route for them, or the daemon stops. ctx
// is the daemon's, not the relay's.
func (s *sessionOptionsSender) run(ctx context.Context) {
	closingFailures := 0
	for {
		report := s.newest()
		if report == nil {
			select {
			case <-s.wake:
			case <-s.relay.closed:
				if s.newest() == nil {
					return
				}
			case <-ctx.Done():
				return
			}
			continue
		}
		if s.relay.leaseLost.Load() {
			return
		}

		err := s.send(ctx, *report)
		switch {
		case err == nil:
			closingFailures = 0
			s.settle(report)
		case s.relay.noteLeaseLost(err):
			return
		case dash.NotFound(err):
			s.relay.say("Dash takes no session options, sending no more for this runner: %v", err)
			return
		case refusedForGood(err):
			s.relay.say("dropped the session options Dash refused: %v", err)
			s.settle(report)
		default:
			if s.relay.isClosing() {
				closingFailures++
			}
			if !s.waitToRetry(ctx, closingFailures, err) {
				return
			}
		}
	}
}

// waitToRetry waits before the next attempt, and answers false when there is to
// be none.
func (s *sessionOptionsSender) waitToRetry(ctx context.Context, closingFailures int, cause error) bool {
	if closingFailures >= resultAttempts {
		s.relay.say("could not send the chat's session options: %v", cause)
		return false
	}
	if !sleep(ctx, s.relay.supervisor.resultRetry()) {
		s.relay.say("stopping, the chat's session options are not sent: %v", cause)
		return false
	}
	return true
}

func (s *sessionOptionsSender) send(ctx context.Context, report dash.SessionOptions) error {
	return s.relay.call(ctx, true, func(call context.Context) error {
		return s.relay.supervisor.Link.ReportSessionOptions(call, s.relay.taskID, s.relay.claimID, report)
	})
}

// refusedForGood says whether Dash answered that it will not take the request,
// however often it is sent.
func refusedForGood(err error) bool {
	return dash.RefusedAsInvalid(err) ||
		errors.Is(err, dash.ErrKeyRejected) ||
		errors.Is(err, dash.ErrTasksNotPermitted) ||
		errors.Is(err, dash.ErrCredentialsRevoked)
}
