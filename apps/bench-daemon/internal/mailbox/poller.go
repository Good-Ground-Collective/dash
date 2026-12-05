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
)

const (
	defaultBusyPoll     = 2 * time.Second
	defaultIdlePoll     = 30 * time.Second
	defaultPresencePoll = 10 * time.Second
)

// Link is how the Poller talks to Dash as this bench's agents.
type Link interface {
	// FetchAnswers asks for the answers waiting, oldest first, marking none.
	FetchAnswers(ctx context.Context) (dash.AnswerBatch, error)

	// AckAnswers tells Dash these answers are in their inboxes.
	AckAnswers(ctx context.Context, questionIDs []string) error

	// FetchPresence asks whether the owner is away; etag is the last reading's.
	FetchPresence(ctx context.Context, etag string) (dash.Presence, error)
}

// Timing says how often the Poller asks. A zero value takes its default.
type Timing struct {
	// BusyPoll is how often answers are fetched while a delivered question has
	// no answer yet. Default 2 seconds.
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

// Poller brings the answers given in Dash to the agents that asked, writing
// each into its session's inbox, and keeps the owner's "I'm away" flag where
// the hooks read it. It does what the hooks' relay does for these two calls,
// so the hook reads one format wherever the bench's mailbox is sent from.
//
// When Holding is set the Poller asks only while it is held, as the hooks'
// relay asks only while it holds the claim.
//
// Answers and presence are asked for apart, each on its own pace and with its
// own trouble: neither waits on the other.
type Poller struct {
	Link Link

	// Root is the folder holding one folder per session, each with an inbox/.
	Root string

	// AwayCache is the file the owner's "I'm away" flag is kept in.
	AwayCache string

	// Awaiting says whether the Forwarder has delivered a question still
	// without its answer. The Poller removes a question once its answer is
	// written and acknowledged. Nil means none is ever awaited.
	Awaiting *Awaiting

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
		p.keep(ctx, "answers", p.pollAnswers, func() time.Duration {
			if p.Awaiting.Any() {
				return orDefault(p.Timing.BusyPoll, defaultBusyPoll)
			}
			return orDefault(p.Timing.IdlePoll, defaultIdlePoll)
		})
	})
	running.Go(func() {
		p.keep(ctx, "presence", p.refreshPresence, func() time.Duration {
			return orDefault(p.Timing.PresencePoll, defaultPresencePoll)
		})
	})
	running.Wait()
}

// keep calls ask until ctx ends, waiting pace between calls that succeed, the
// rejected pace after Dash refuses the key and a backoff, never shorter than
// pace, after any other failure. It says so once when asking starts failing and
// once when it recovers.
func (p *Poller) keep(ctx context.Context, what string, ask func(context.Context) error, pace func() time.Duration) {
	failures := 0
	rejected := false
	for {
		if p.Holding != nil && !p.Holding.Held() {
			if !sleep(ctx, pace()) {
				return
			}
			continue
		}

		err := ask(ctx)
		if ctx.Err() != nil {
			return
		}

		wait := pace()
		switch {
		case errors.Is(err, dash.ErrKeyRejected):
			if !rejected {
				p.say("Dash rejected the bench key, asking for %s again later: %v", what, err)
			}
			rejected = true
			failures = 0
			wait = orDefault(p.Timing.RejectedPoll, 10*time.Minute)
		case err != nil:
			if failures == 0 {
				p.say("could not ask Dash for %s, will try again: %v", what, err)
			}
			failures++
			rejected = false
			wait = max(wait, backoff.Delay(failures, p.Timing.MinBackoff, p.Timing.MaxBackoff))
		default:
			if failures > 0 || rejected {
				p.say("asking Dash for %s works again", what)
			}
			failures = 0
			rejected = false
		}

		if !sleep(ctx, wait) {
			return
		}
	}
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
