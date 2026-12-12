package harnessupdate

import (
	"context"
	"errors"
	"fmt"
	"io"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backoff"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/messageid"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	defaultPoll        = 30 * time.Second
	defaultIdleCheck   = 5 * time.Second
	defaultIdleTimeout = 30 * time.Minute
	defaultRunTimeout  = 15 * time.Minute
	refusedPoll        = 10 * time.Minute
)

// Link is how the Updater talks to Dash as this bench.
type Link interface {
	// FetchCommands asks for the harness updates Dash holds for the bench.
	FetchCommands(ctx context.Context) (dash.CommandBatch, error)
	// ReportResult tells Dash how an update went.
	ReportResult(ctx context.Context, message standards.BenchCommandResultV2) error
}

// Activity says whether an agent using a harness is at work on the bench.
type Activity interface {
	Busy(harnessID string) bool
}

// Updater asks Dash for harness updates and runs the ones in the allowlist, one
// at a time. It waits until no agent using the harness is working, gives up on
// that after IdleTimeout and reports the update as deferred, and after an update
// reads the harness's version again and reports it.
type Updater struct {
	Link     Link
	Activity Activity

	// Runner finds the harnesses and the programs that update them.
	Runner harness.ExecRunner

	// Finder reads a harness's version after its update.
	Finder harness.Finder

	// Out receives a line when asking Dash starts failing and when it recovers,
	// and for each update. Nil discards them.
	Out io.Writer

	// Poll is the time between asking Dash for updates. Zero means 30 seconds.
	Poll time.Duration

	// IdleCheck is how often a waiting update looks again for the harness to be
	// idle. Zero means 5 seconds.
	IdleCheck time.Duration

	// IdleTimeout is how long an update waits for the harness to be idle before
	// it is deferred. Zero means 30 minutes.
	IdleTimeout time.Duration

	// RunTimeout stops an update command that takes longer. Zero means 15 minutes.
	RunTimeout time.Duration

	// MinBackoff and MaxBackoff bound the wait between attempts while Dash is
	// unreachable. Zero means one second and five minutes.
	MinBackoff time.Duration
	MaxBackoff time.Duration

	// Now is the current time. A nil Now means time.Now.
	Now func() time.Time

	// OnWait, when set, is called with the harness's id each time an update
	// finds an agent using the harness working and waits.
	OnWait func(harnessID string)

	// Home is the bench user's home directory, where the claude-plugins action
	// links ~/.local/bin/flight-rules.
	Home string

	// Daemon is the bench daemon's own update, which the bench-daemon action
	// runs. Nil means this daemon cannot update itself.
	Daemon DaemonUpdates

	// Restart stops the daemon so its service manager starts the new binary. The
	// Updater calls it only after Dash has taken the result of a bench-daemon
	// update that replaced the binary. Nil means nothing is restarted.
	Restart func()

	unreported     *standards.BenchCommandResultV2
	restartPending bool
}

// Run asks Dash for updates until ctx ends. It never stops for trouble with
// Dash: a bench that was not paired for updates, or whose key Dash refuses,
// asks again every ten minutes, in case it is paired again. A result Dash has
// not taken is kept and sent before anything else is run.
func (u *Updater) Run(ctx context.Context) {
	failures := 0
	refused := false

	for {
		wait := u.poll()

		switch err := u.cycle(ctx); {
		case ctx.Err() != nil:
			return
		case errors.Is(err, dash.ErrHarnessUpdatesNotGranted), errors.Is(err, dash.ErrKeyRejected):
			if !refused {
				u.say("Dash has no harness updates for this bench, asking again later: %v", err)
			}
			refused = true
			failures = 0
			wait = refusedPoll
		case err != nil:
			if failures == 0 {
				u.say("could not ask Dash for harness updates, will try again: %v", err)
			}
			failures++
			wait = backoff.Delay(failures, u.MinBackoff, u.MaxBackoff)
		default:
			if failures > 0 || refused {
				u.say("harness updates are reaching Dash again")
			}
			failures = 0
			refused = false
		}

		if !sleep(ctx, wait) {
			return
		}
	}
}

// cycle sends the result Dash has not taken, if any, and otherwise fetches the
// updates Dash holds and runs them in order. It stops at the first result Dash
// does not take, which it keeps to send next time.
func (u *Updater) cycle(ctx context.Context) error {
	if u.unreported != nil {
		if err := u.deliver(ctx, *u.unreported); err != nil {
			return err
		}
		u.unreported = nil
		if u.restartIfPending() {
			return nil
		}
	}

	batch, err := u.Link.FetchCommands(ctx)
	if err != nil {
		return err
	}
	if batch.Unreadable > 0 {
		u.say("ignored %d harness update requests that were not valid bench.command messages", batch.Unreadable)
	}

	for _, command := range batch.Commands {
		result := u.handle(ctx, command)
		if ctx.Err() != nil {
			return nil
		}

		if err := u.deliver(ctx, result); err != nil {
			u.unreported = &result
			return err
		}
		if u.restartIfPending() {
			return nil
		}
	}
	return nil
}

// restartIfPending restarts the daemon when a bench-daemon update replaced its
// binary and Dash has now taken the result, and says whether it did.
func (u *Updater) restartIfPending() bool {
	if !u.restartPending {
		return false
	}
	u.restartPending = false
	if u.Restart == nil {
		return false
	}
	u.say("restarting to run the updated bench daemon")
	u.Restart()
	return true
}

// deliver sends one result. A result Dash refuses as invalid, such as for an
// update it no longer holds, is dropped, because sending it again cannot help.
func (u *Updater) deliver(ctx context.Context, result standards.BenchCommandResultV2) error {
	err := u.Link.ReportResult(ctx, result)
	if dash.RefusedAsInvalid(err) {
		u.say("Dash did not take the result of update %s, dropping it: %v", result.Payload.CommandID, err)
		return nil
	}
	return err
}

// handle answers one update from Dash with its result. It runs a command only
// when the id is a compiled action or the harness is in the allowlist, the
// request holds nothing but the harness's id, and the harness was installed in
// a way the allowlist can update.
func (u *Updater) handle(ctx context.Context, command dash.Command) standards.BenchCommandResultV2 {
	if command.CarriesCommandLine {
		return u.result(command, failed("Refused: the request carried a command line, which Dash never sends. Nothing ran."))
	}

	if IsAction(command.HarnessID) {
		end := u.runAction(ctx, command.HarnessID)
		if ctx.Err() != nil {
			return standards.BenchCommandResultV2{}
		}
		return u.result(command, end)
	}

	entry, listed := Find(command.HarnessID)
	if !listed {
		return u.result(command, failed(fmt.Sprintf("Refused: %q is not a harness this daemon updates. Nothing ran.", command.HarnessID)))
	}

	installed, err := u.Runner.Resolve(entry.Program)
	if err != nil {
		return u.result(command, failed(fmt.Sprintf("%s is not installed on this bench. Nothing ran.", entry.Program)))
	}
	how := InstallOf(installed)
	update, known := entry.Updates[how]
	if !known {
		return u.result(command, failed(fmt.Sprintf("Refused: %s was installed by %s, which this daemon does not update. Nothing ran.", entry.Program, how)))
	}

	if !u.waitUntilIdle(ctx, command.HarnessID) {
		if ctx.Err() == nil {
			return u.result(command, deferred(fmt.Sprintf("An agent using %s was still working after %s, so nothing ran.", command.HarnessID, u.idleTimeout())))
		}
		return standards.BenchCommandResultV2{}
	}

	u.say("updating %s through %s: %s %v", command.HarnessID, how, update.Program, update.Args)
	finished := runCommand(ctx, u.Runner, update, u.runTimeout())
	if ctx.Err() != nil {
		return standards.BenchCommandResultV2{}
	}

	version, _ := u.Finder.VersionOf(ctx, command.HarnessID)
	return u.result(command, outcome(finished, version))
}

// waitUntilIdle waits until no agent using the harness is working, and is false
// when IdleTimeout passes first or ctx ends.
func (u *Updater) waitUntilIdle(ctx context.Context, harnessID string) bool {
	deadline := u.now().Add(u.idleTimeout())
	for u.Activity != nil && u.Activity.Busy(harnessID) {
		if u.OnWait != nil {
			u.OnWait(harnessID)
		}
		if !u.now().Before(deadline) || !sleep(ctx, u.idleCheck()) {
			return false
		}
	}
	return true
}

type ending struct {
	outcome standards.BenchCommandResultV2PayloadOutcome
	status  *int
	tail    string
	version string
}

func failed(reason string) ending {
	return ending{outcome: standards.BenchCommandResultV2PayloadOutcomeFailed, tail: reason}
}

func deferred(reason string) ending {
	return ending{outcome: standards.BenchCommandResultV2PayloadOutcomeDeferred, tail: reason}
}

func outcome(finished ran, version string) ending {
	switch {
	case finished.ExitStatus == nil:
		return ending{
			outcome: standards.BenchCommandResultV2PayloadOutcomeFailed,
			tail:    finished.Problem + "\n" + finished.Output,
			version: version,
		}
	case *finished.ExitStatus == 0:
		return ending{
			outcome: standards.BenchCommandResultV2PayloadOutcomeUpdated,
			status:  finished.ExitStatus,
			tail:    finished.Output,
			version: version,
		}
	default:
		return ending{
			outcome: standards.BenchCommandResultV2PayloadOutcomeFailed,
			status:  finished.ExitStatus,
			tail:    finished.Output,
			version: version,
		}
	}
}

func (u *Updater) result(command dash.Command, end ending) standards.BenchCommandResultV2 {
	payload := standards.BenchCommandResultV2Payload{
		CommandID:  command.CommandID,
		HarnessID:  command.HarnessID,
		Outcome:    end.outcome,
		ExitStatus: end.status,
		OutputTail: Tail(end.tail),
	}
	if end.version != "" {
		payload.VersionAfter = &end.version
	}
	return standards.BenchCommandResultV2{
		ID:            messageid.New(),
		Kind:          "bench.command-result",
		SchemaVersion: "2.0",
		EmittedAt:     u.now().UTC(),
		Payload:       payload,
	}
}

func (u *Updater) say(format string, args ...any) {
	if u.Out != nil {
		_, _ = fmt.Fprintf(u.Out, format+"\n", args...)
	}
}

func (u *Updater) now() time.Time {
	if u.Now == nil {
		return time.Now()
	}
	return u.Now()
}

func (u *Updater) poll() time.Duration        { return orDefault(u.Poll, defaultPoll) }
func (u *Updater) idleCheck() time.Duration   { return orDefault(u.IdleCheck, defaultIdleCheck) }
func (u *Updater) idleTimeout() time.Duration { return orDefault(u.IdleTimeout, defaultIdleTimeout) }
func (u *Updater) runTimeout() time.Duration  { return orDefault(u.RunTimeout, defaultRunTimeout) }

func orDefault(value, fallback time.Duration) time.Duration {
	if value == 0 {
		return fallback
	}
	return value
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
