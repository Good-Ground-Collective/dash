package selfupdate

import (
	"context"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backoff"
)

// Watch checks for a newer release shortly after it starts and then every
// Interval, installing one when it finds it. It returns true once a new binary
// is in place, which is when the caller should exit so the service manager
// starts it, and false when ctx is cancelled first. A check that fails is
// logged and tried again at the next interval.
func (u *Updater) Watch(ctx context.Context) bool {
	interval := u.Interval
	if interval <= 0 {
		interval = DefaultInterval
	}
	delay := u.InitialDelay
	if delay <= 0 {
		delay = DefaultInitialDelay
	}

	timer := time.NewTimer(delay)
	defer timer.Stop()
	failures := 0
	for {
		select {
		case <-ctx.Done():
			return false
		case <-timer.C:
		}

		check, err := u.Update(ctx)
		if check.Outcome == OutcomeUpdated {
			u.say("Updated from %s to %s; restarting to run it.", u.Current, check.Latest)
			return true
		}
		if err == nil {
			failures = 0
			timer.Reset(interval)
			continue
		}

		failures++
		u.say("Update check failed, keeping version %s: %v", u.Current, err)
		timer.Reset(backoff.Delay(failures, delay, interval))
	}
}
