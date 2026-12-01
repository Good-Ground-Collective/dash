package sampling

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"net/http"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

// outages remembers which kinds of report are failing, so a line is said when
// one starts failing and when it recovers, and not for every failed attempt.
type outages struct {
	mu      sync.Mutex
	failing map[string]bool
}

func (o *outages) begin(kind string) bool {
	o.mu.Lock()
	defer o.mu.Unlock()

	if o.failing == nil {
		o.failing = map[string]bool{}
	}
	started := !o.failing[kind]
	o.failing[kind] = true
	return started
}

func (o *outages) end(kind string) bool {
	o.mu.Lock()
	defer o.mu.Unlock()

	ended := o.failing[kind]
	delete(o.failing, kind)
	return ended
}

func (s *Sampler) say(format string, args ...any) {
	if s.out != nil {
		_, _ = fmt.Fprintf(s.out, format+"\n", args...)
	}
}

func (s *Sampler) noteFailure(kind string, err error) {
	if s.outages.begin(kind) {
		s.say("could not send %s, will try again: %v", kind, err)
	}
}

func (s *Sampler) noteSuccess(kind string) {
	if s.outages.end(kind) {
		s.say("%s are reaching Dash again", kind)
	}
}

// deliver repeats send until Dash takes it, waiting twice as long after each
// failure up to the longest backoff, and reports false only when ctx ended
// first. A message Dash refuses as invalid is given up on, because sending it
// again cannot change the answer.
func (s *Sampler) deliver(ctx context.Context, kind string, send func(context.Context) error) bool {
	for failures := 1; ; failures++ {
		err := send(ctx)
		if ctx.Err() != nil {
			return false
		}

		if err == nil {
			s.outages.end(refusedKind(kind))
			s.noteSuccess(kind)
			return true
		}
		if refusedAsInvalid(err) {
			if s.outages.begin(refusedKind(kind)) {
				s.say("Dash refused %s, giving up on them: %v", kind, err)
			}
			return true
		}

		s.noteFailure(kind, err)
		if !sleep(ctx, s.backoff(failures)) {
			return false
		}
	}
}

// refusedKind is the outages key for a run of refusals of kind, kept apart from
// the failures of kind so each is said once and reset by its own recovery.
func refusedKind(kind string) string {
	return kind + " refused"
}

// refusedAsInvalid is true when Dash answered that the message itself is wrong,
// as opposed to being busy, down, or refusing the key.
func refusedAsInvalid(err error) bool {
	var status *dash.StatusError
	if !errors.As(err, &status) {
		return false
	}
	switch status.Status {
	case http.StatusRequestTimeout, http.StatusTooEarly, http.StatusTooManyRequests:
		return false
	default:
		return status.Status >= 400 && status.Status < 500
	}
}

// backoff doubles from the shortest wait with each failure in a row, capped at
// the longest, and is spread by up to half so benches don't retry in step.
func (s *Sampler) backoff(failures int) time.Duration {
	ceiling := s.timing.MinBackoff
	for range min(failures-1, 30) {
		ceiling = min(ceiling*2, s.timing.MaxBackoff)
	}
	return time.Duration(float64(ceiling) * (0.5 + rand.Float64()/2))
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
