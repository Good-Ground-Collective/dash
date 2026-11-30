package heartbeats

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math/rand/v2"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/relaylock"
)

const (
	defaultPollInterval = time.Second
	defaultMinBackoff   = time.Second
	defaultMaxBackoff   = 5 * time.Minute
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

// Run forwards the outbox until ctx is done, which is not an error. If a hooks
// relay is running when it starts, Run waits for that relay to finish and then
// takes over.
func (f *Forwarder) Run(ctx context.Context) error {
	claim := relaylock.Lock{PIDPath: f.Dir.RelayPID()}
	if !f.waitForClaim(ctx, claim) {
		return nil
	}
	defer func() {
		if err := claim.Release(); err != nil {
			f.say("could not give up the heartbeat claim: %v", err)
		}
	}()

	failures := 0
	for {
		err := f.deliverAll(ctx)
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

func (f *Forwarder) waitForClaim(ctx context.Context, claim relaylock.Lock) bool {
	waiting := false
	for {
		acquired, err := claim.Acquire()
		if err == nil && acquired {
			return true
		}
		if !waiting && err != nil {
			f.say("could not take over sending heartbeats, retrying: %v", err)
		}
		if !waiting && err == nil {
			f.say("the hooks' relay is sending heartbeats; taking over when it finishes")
		}
		waiting = true
		if !sleep(ctx, f.pollInterval()) {
			return false
		}
	}
}

func (f *Forwarder) pollInterval() time.Duration {
	if f.PollInterval == 0 {
		return defaultPollInterval
	}
	return f.PollInterval
}

// backoff doubles from MinBackoff with each failure in a row, capped at
// MaxBackoff, and is spread by up to half so benches don't retry in step.
func (f *Forwarder) backoff(failures int) time.Duration {
	minimum, maximum := f.MinBackoff, f.MaxBackoff
	if minimum == 0 {
		minimum = defaultMinBackoff
	}
	if maximum == 0 {
		maximum = defaultMaxBackoff
	}

	ceiling := minimum
	for range min(failures-1, 30) {
		ceiling = min(ceiling*2, maximum)
	}
	return time.Duration(float64(ceiling) * (0.5 + rand.Float64()/2))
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
