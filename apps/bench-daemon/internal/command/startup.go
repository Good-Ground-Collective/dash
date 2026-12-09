package command

import (
	"context"
	"errors"
	"fmt"
	"io"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backoff"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/configcache"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
)

// startingConfig is the config `run` starts from, and whether Dash sent it
// just now. A key Dash rejects, or a request Dash refuses as invalid, is an error. When Dash cannot be reached it is
// the last config kept, which the sampler's config poll replaces once Dash
// answers; with none kept it waits for Dash, retrying with the forwarder's
// backoff and saying so once for each failed attempt, and returns early with no
// error only when ctx ends.
func (d *Daemon) startingConfig(ctx context.Context, bench pairedBench) (dash.ConfigAnswer, bool, error) {
	cache := configcache.New(d.ConfigCachePath)

	for failures := 1; ; failures++ {
		answer, err := d.fetchConfig(ctx, bench)
		if err == nil {
			d.cacheConfig(d.Out, bench, answer)
			return answer, true, nil
		}
		if ctx.Err() != nil {
			return dash.ConfigAnswer{}, false, nil
		}
		if errors.Is(err, dash.ErrKeyRejected) || dash.RefusedAsInvalid(err) {
			return dash.ConfigAnswer{}, false, err
		}

		kept, found, loadErr := cache.Load(bench.settings.APIURL, bench.settings.BenchID)
		if loadErr != nil {
			d.say("Ignoring the kept config: %v", loadErr)
		}
		if found {
			d.say("Could not reach Dash, starting from the last config it sent: %v", err)
			return kept, false, nil
		}

		wait := backoff.Delay(failures, d.Timing.MinBackoff, d.Timing.MaxBackoff)
		d.say("Could not reach Dash and there is no earlier config, trying again in %s: %v", wait.Round(time.Millisecond), err)
		if !sleep(ctx, wait) {
			return dash.ConfigAnswer{}, false, nil
		}
	}
}

// cacheConfig keeps answer for the next start. Not being able to is said to
// out, which is the writer shared by the goroutines once they run, and is not
// fatal.
func (d *Daemon) cacheConfig(out io.Writer, bench pairedBench, answer dash.ConfigAnswer) {
	err := configcache.New(d.ConfigCachePath).Save(bench.settings.APIURL, bench.settings.BenchID, answer)
	if err != nil {
		_, _ = fmt.Fprintf(out, "Could not keep the config for the next start: %v\n", err)
	}
}

// lockedKeychainRetryMax bounds the wait between reads of a locked keychain, so
// the daemon is working within this long of someone unlocking it.
const lockedKeychainRetryMax = 30 * time.Second

// awaitPairedBench loads the pairing, and while the login keychain is locked,
// as it is after every reboot until someone unlocks it, waits instead of
// failing so the service manager does not restart the daemon in a loop. It
// says once that the keychain is locked and what unlocks it, retries with the
// backoff, and says once when the key could be read. It reports false with no
// error only when ctx ends first.
func (d *Daemon) awaitPairedBench(ctx context.Context) (pairedBench, bool, error) {
	maxWait := lockedKeychainRetryMax
	if d.Timing.MaxBackoff > 0 {
		maxWait = min(maxWait, d.Timing.MaxBackoff)
	}

	for failures := 1; ; failures++ {
		bench, err := d.loadPairedBench(ctx)
		if !errors.Is(err, keychain.ErrLocked) {
			if failures > 1 && err == nil {
				d.say("The login keychain is unlocked, starting.")
			}
			return bench, err == nil, err
		}

		if failures == 1 {
			d.say("The login keychain is locked, so the bench key cannot be read. Unlock it with: %s. Retrying until it is.", keychain.UnlockCommand)
		}
		if !sleep(ctx, backoff.Delay(failures, d.Timing.MinBackoff, maxWait)) {
			return pairedBench{}, false, nil
		}
	}
}

// sleep waits for wait and reports false if ctx ended first.
func sleep(ctx context.Context, wait time.Duration) bool {
	timer := time.NewTimer(wait)
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return false
	case <-timer.C:
		return true
	}
}
