package mailbox

import (
	"context"
	"errors"
	"fmt"
	"io"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backoff"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	defaultBusyPoll     = 2 * time.Second
	defaultIdlePoll     = 30 * time.Second
	defaultPresencePoll = 10 * time.Second
)

// Link is how the Poller talks to Dash as this bench's agents.
type Link interface {
	// FetchInbox asks for the answers, artifact statuses and artifact comments
	// waiting, oldest first, marking none.
	FetchInbox(ctx context.Context) (dash.InboxBatch, error)

	// AckInbox tells Dash these items are in their inboxes, and answers which
	// it marked and which it ignored.
	AckInbox(ctx context.Context, ids []string) (dash.InboxAck, error)

	// FetchStops asks for the stop requests waiting, oldest first, marking none.
	FetchStops(ctx context.Context) ([]standards.AgentStopV1, error)

	// AckStops tells Dash these stop requests are in their inboxes.
	AckStops(ctx context.Context, stopIDs []string) (dash.StopAck, error)

	// FetchPresence asks whether the owner is away; etag is the last reading's.
	FetchPresence(ctx context.Context, etag string) (dash.Presence, error)
}

// Timing says how often the Poller asks. A zero value takes its default.
type Timing struct {
	// BusyPoll is how often answers are fetched while a delivered question has
	// no answer yet, a delivered artifact has no verdict yet (for up to two
	// minutes) or an acknowledgement is pending. Default 2 seconds.
	BusyPoll time.Duration

	// IdlePoll is how often answers are fetched otherwise. Default 30 seconds.
	IdlePoll time.Duration

	// PresencePoll is how often presence is fetched. Default 10 seconds.
	PresencePoll time.Duration

	// RejectedPoll is how long either call waits to ask again after Dash
	// refuses the key. Default ten minutes.
	RejectedPoll time.Duration

	// MinBackoff and MaxBackoff bound the wait after a failure. A wait is never
	// shorter than the call's usual pace. Default one second and five minutes.
	MinBackoff time.Duration
	MaxBackoff time.Duration
}

// Poller brings the answers given in Dash, and the verdicts and comments on
// the agents' artifacts, to the agents they are for, writing each into its
// session's inbox, and keeps the owner's "I'm away" flag where
// the hooks read it. It does what the hooks' relay does for these two calls,
// so the hook reads one format wherever the bench's mailbox is sent from.
//
// When Holding is set the Poller asks only while it is held, as the hooks'
// relay asks only while it holds the claim.
//
// Stop requests made in Dash are collected on the answers' cadence and with
// the answers' trouble, and written to each session's inbox for the agent to
// read.
//
// Answers and presence are asked for apart, each on its own pace and with its
// own trouble: neither waits on the other.
type Poller struct {
	Link Link

	// Root is the folder holding one folder per session, each with an inbox/.
	Root string

	// AwayCache is the file the owner's "I'm away" flag is kept in.
	AwayCache string

	// Runs is the mailboxes of task runs, beside Root. Nil means there are none.
	Runs RunMailboxes

	// Questions is the set the Forwarder opens as it delivers questions and
	// artifacts, kept in the file the hooks' relay keeps. The Poller moves a
	// question to its pending acknowledgements once its answer is written, and
	// forgets it once Dash has taken the acknowledgement; it stops awaiting an
	// artifact once its verdict is handled. Nil means none is ever open.
	Questions *OpenQuestions

	// Out receives a line when asking Dash starts failing and when it recovers,
	// once per run of failures. Nil discards them.
	Out io.Writer

	// RelayLog receives each answer set aside or not written. Nil discards them.
	RelayLog LogFunc

	Timing Timing

	// Holding, when set, is the claim the Poller asks under: while it is not
	// held the Poller makes no request and keeps ticking at its usual pace.
	// Nil means no claim is needed.
	Holding *Holding

	// Lease, when set, is told when Dash refuses the bench key to a call and
	// when it accepts one, so the reader lease is not kept while answers cannot
	// be fetched. Nil means there is none.
	Lease *ReaderLeaseKeeper

	// Now is the current time. A nil Now means time.Now.
	Now func() time.Time

	// etag and last are the presence reading held, touched only by the
	// presence loop.
	etag string
	last *reading
}

// Run asks for answers and presence until ctx ends, which is not an error.
func (p *Poller) Run(ctx context.Context) {
	var running sync.WaitGroup
	running.Go(func() {
		p.keep(ctx, "answers", p.pollInboxAndStops, true, []<-chan struct{}{p.Questions.Wake(), p.Holding.Wake()}, func() time.Duration {
			if p.Questions.Any() {
				return orDefault(p.Timing.BusyPoll, defaultBusyPoll)
			}
			return orDefault(p.Timing.IdlePoll, defaultIdlePoll)
		})
	})
	running.Go(func() {
		p.keep(ctx, "presence", p.refreshPresence, false, []<-chan struct{}{p.Holding.Wake()}, func() time.Duration {
			return orDefault(p.Timing.PresencePoll, defaultPresencePoll)
		})
	})
	running.Wait()
}

// keep calls ask until ctx ends, waiting pace between calls that succeed, the
// rejected pace after Dash refuses the key and, when backingOff, a backoff,
// never shorter than pace, after any other failure; presence does not back off
// and asks again at its next interval. It says so once when asking starts
// failing and once when it recovers. A value on wakes ends a wait at the usual pace early,
// but never a rejected or backoff wait.
func (p *Poller) keep(ctx context.Context, what string, ask func(context.Context) error, backingOff bool, wakes []<-chan struct{}, pace func() time.Duration) {
	failures := 0
	rejected := false
	for {
		if p.Holding != nil && !p.Holding.Held() {
			if !sleepUnlessWoken(ctx, pace(), wakes) {
				return
			}
			continue
		}

		drain(wakes)
		err := ask(ctx)
		if ctx.Err() != nil {
			return
		}

		wait := pace()
		usualPace := false
		switch {
		case errors.Is(err, dash.ErrKeyRejected):
			if !rejected {
				p.say("Dash rejected the bench key, asking for %s again later: %v", what, err)
			}
			rejected = true
			p.Lease.Rejected(what, true)
			failures = 0
			wait = orDefault(p.Timing.RejectedPoll, 10*time.Minute)
		case err != nil:
			if failures == 0 {
				p.say("could not ask Dash for %s, will try again: %v", what, err)
			}
			failures++
			rejected = false
			if backingOff {
				wait = max(wait, backoff.Delay(failures, p.Timing.MinBackoff, p.Timing.MaxBackoff))
			}
		default:
			if failures > 0 || rejected {
				p.say("asking Dash for %s works again", what)
			}
			failures = 0
			rejected = false
			p.Lease.Rejected(what, false)
			usualPace = true
		}

		if usualPace {
			if !sleepUnlessWoken(ctx, wait, wakes) {
				return
			}
			continue
		}
		if !sleep(ctx, wait) {
			return
		}
	}
}

func drain(wakes []<-chan struct{}) {
	for _, wake := range wakes {
		select {
		case <-wake:
		default:
		}
	}
}

// sleepUnlessWoken waits d, or until a value arrives on the first two wakes,
// and is false once ctx ends.
func sleepUnlessWoken(ctx context.Context, d time.Duration, wakes []<-chan struct{}) bool {
	timer := time.NewTimer(d)
	defer timer.Stop()

	var first, second <-chan struct{}
	if len(wakes) > 0 {
		first = wakes[0]
	}
	if len(wakes) > 1 {
		second = wakes[1]
	}
	select {
	case <-ctx.Done():
		return false
	case <-timer.C:
	case <-first:
	case <-second:
	}
	return ctx.Err() == nil
}

func (p *Poller) say(format string, args ...any) {
	if p.Out != nil {
		_, _ = fmt.Fprintf(p.Out, format+"\n", args...)
	}
}

func (p *Poller) logRelay(format string, args ...any) {
	if p.RelayLog != nil {
		p.RelayLog(p.now(), format, args...)
	}
}

func (p *Poller) now() time.Time {
	if p.Now == nil {
		return time.Now()
	}
	return p.Now()
}

func orDefault(value, fallback time.Duration) time.Duration {
	if value == 0 {
		return fallback
	}
	return value
}
