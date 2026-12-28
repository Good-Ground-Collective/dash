package heartbeats

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backoff"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/relaylock"
)

const (
	defaultPollInterval = time.Second
	releaseTimeout      = 5 * time.Second
)

// SendFunc sends one batch of heartbeats to Dash and answers one result per
// heartbeat. Any error means the batch was not taken and will be sent again.
type SendFunc func(ctx context.Context, heartbeats []json.RawMessage) ([]dash.HeartbeatResult, error)

// Forwarder sends the hooks' outbox to Dash for as long as it runs. While it
// runs it holds the claim the hooks check before starting a relay, so the two
// never send at once, and it lets the claim go when it stops.
//
// A heartbeat leaves the outbox's unsent part only when Dash has answered for
// it. While Dash is unreachable the lines stay where they are and the
// Forwarder retries, waiting twice as long after each failure up to MaxBackoff,
// for as long as the outage lasts.
type Forwarder struct {
	Dir  Dir
	Send SendFunc

	// Claim says when this Forwarder may send. Nil means the single-sender
	// claim in Dir's relay.pid, which the hooks' relay also takes.
	Claim Claim

	// RelayLog receives the problems with single heartbeats. Nil writes them
	// to Dir's relay.log.
	RelayLog func(now time.Time, format string, args ...any)

	// Out receives a line when sending starts failing and when it recovers. Nil discards them.
	Out io.Writer

	// PollInterval is how often a caught-up Forwarder looks for new lines.
	// Zero means one second.
	PollInterval time.Duration

	// MinBackoff and MaxBackoff bound the wait between attempts while Dash is
	// unreachable. Zero means one second and five minutes.
	MinBackoff time.Duration
	MaxBackoff time.Duration
}

// Claim is what a Forwarder must hold to send. relaylock.Lock is one.
type Claim interface {
	Acquire(ctx context.Context) (bool, error)
	Release(ctx context.Context) error
}

// Run forwards the outbox until ctx is done, which is not an error. It takes
// the claim before every pass over the outbox, so a claim that went stale or
// that another process took is noticed within a poll: it is written again when
// this process still holds it or nobody does, and Run sends nothing while
// another live process holds it. While it waits it asks the process holding
// the claim to hand it over, and the hooks' relay does so within a poll.
func (f *Forwarder) Run(ctx context.Context) error {
	claim := f.Claim
	if claim == nil {
		claim = relaylock.Lock{PIDPath: f.Dir.RelayPID()}
	}
	defer f.giveUpClaim(ctx, claim)

	failures := 0
	waiting := false
	for {
		holding, err := claim.Acquire(ctx)
		if ctx.Err() != nil {
			return nil
		}
		if !holding {
			f.waitForClaim(&waiting, err)
			if !sleep(ctx, f.pollInterval()) {
				return nil
			}
			continue
		}
		if waiting {
			waiting = false
			if f.Claim == nil {
				f.Dir.withdrawTakeover()
				f.say("took over sending heartbeats")
			}
		}

		err = f.deliverAll(ctx)
		if ctx.Err() != nil {
			return nil
		}

		if err == nil {
			if failures > 0 {
				f.say("heartbeats are reaching Dash again")
			}
			failures = 0
			if !sleep(ctx, f.pollInterval()) {
				return nil
			}
			continue
		}

		if failures == 0 {
			f.say("could not send heartbeats, keeping them and retrying: %v", err)
		}
		failures++
		if !sleep(ctx, f.backoff(failures)) {
			return nil
		}
	}
}

// DeliverOnce makes one pass over the outbox, taking no claim. Run must have
// ended.
func (f *Forwarder) DeliverOnce(ctx context.Context) error {
	if err := f.deliverAll(ctx); err != nil {
		return fmt.Errorf("could not send heartbeats: %w", err)
	}
	return nil
}

// waitForClaim says why Run is not sending, once per wait, and asks the
// holder to hand the claim over.
func (f *Forwarder) waitForClaim(waiting *bool, acquireErr error) {
	if *waiting || f.Claim != nil {
		return
	}
	*waiting = true

	if acquireErr != nil {
		f.say("could not take over sending heartbeats, retrying: %v", acquireErr)
		return
	}
	f.say("another process is sending heartbeats; taking over when it hands over")
	if err := f.Dir.requestTakeover(); err != nil {
		f.say("could not ask it to hand over: %v", err)
	}
}

// giveUpClaim lets go of the claim and withdraws the takeover request. It
// uses a context of its own, so the claim is still given up when ctx is what
// ended Run.
func (f *Forwarder) giveUpClaim(ctx context.Context, claim Claim) {
	if f.Claim == nil {
		f.Dir.withdrawTakeover()
	}

	releasing, cancel := context.WithTimeout(context.WithoutCancel(ctx), releaseTimeout)
	defer cancel()
	if err := claim.Release(releasing); err != nil {
		f.say("could not give up the heartbeat claim: %v", err)
	}
}

func (f *Forwarder) pollInterval() time.Duration {
	if f.PollInterval == 0 {
		return defaultPollInterval
	}
	return f.PollInterval
}

// backoff is the wait after the failures-th failure in a row.
func (f *Forwarder) backoff(failures int) time.Duration {
	return backoff.Delay(failures, f.MinBackoff, f.MaxBackoff)
}

func (f *Forwarder) say(format string, args ...any) {
	if f.Out != nil {
		_, _ = fmt.Fprintf(f.Out, format+"\n", args...)
	}
}

// sleep waits for d and reports false if ctx ended first.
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
