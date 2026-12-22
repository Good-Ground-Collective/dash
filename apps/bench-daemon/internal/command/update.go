package command

import (
	"context"
	"errors"
	"fmt"
	"sync"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/selfupdate"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

// ErrNoUpdater means this build was not given a way to update itself.
var ErrNoUpdater = errors.New("this bench-daemon cannot update itself")

// autoUpdateOff says whether the config file turns automatic updates off. The
// file is what an installed service reads too, so this is what it will do. A
// file that cannot be read counts as off: a daemon that cannot read its own
// config cannot serve either.
func (d *Daemon) autoUpdateOff() bool {
	stored, err := d.Settings.AutoUpdate()
	return err != nil || (stored != nil && !*stored)
}

// runsAsService says whether a service manager started this `run`, which will
// start it again after it exits, whatever the config file says about updates.
func (d *Daemon) runsAsService() bool {
	return d.Updater != nil && d.Getenv != nil && d.Getenv(service.ManagedVariable) == "1"
}

// updatesItself says whether a running `run` replaces its own binary: only
// one that a service manager started, because the service definition sets
// service.ManagedVariable, only when the config file does not turn updates off,
// and only for a release build, since a development build has no version to
// compare.
func (d *Daemon) updatesItself() bool {
	if !d.runsAsService() || d.autoUpdateOff() {
		return false
	}
	_, release := selfupdate.ParseVersion(d.Updater.Current)
	return release
}

// serveWithUpdates is Serve, plus a watch for newer releases when this daemon
// updates itself. Once a new binary is in place the watch stops Serve through
// the same context cancellation a SIGTERM causes, so heartbeat cursors and the
// metrics backlog are saved, and `run` exits cleanly for the service manager to
// start the new version. The stop, and the restart a harness update asks for,
// wait for running tasks to end, for at most the Daemon's RestartWait.
func (d *Daemon) serveWithUpdates(ctx context.Context) error {
	if !d.runsAsService() {
		return d.Serve(ctx)
	}

	running, stop := context.WithCancel(ctx)
	defer stop()

	out := &sharedWriter{w: d.Out}
	updater := *d.Updater
	updater.Out = out
	served := *d
	served.Out = out
	served.Updater = &updater
	served.taskBusy = &tasks.Busy{}
	served.restart = func() { served.stopWhenIdle(running, stop) }

	var watching sync.WaitGroup
	if d.updatesItself() {
		watching.Go(func() {
			if updater.Watch(running) {
				served.stopWhenIdle(running, stop)
			}
		})
	}

	err := served.Serve(running)
	stop()
	watching.Wait()
	return err
}

// Update installs the newest release now, the same way a running service does
// every hour. With checkOnly it says whether a newer release exists and
// installs nothing.
func (d *Daemon) Update(ctx context.Context, checkOnly bool) error {
	if d.Updater == nil {
		return ErrNoUpdater
	}

	run := d.Updater.Update
	if checkOnly {
		run = d.Updater.Check
	}
	check, err := run(ctx)
	if err != nil {
		return err
	}

	switch check.Outcome {
	case selfupdate.OutcomeCurrent:
		d.say("Version %s is the latest release.", d.Updater.Current)
	case selfupdate.OutcomeAvailable:
		d.say("Version %s is available; this is %s. Run `bench-daemon update` to install it.", check.Latest, d.Updater.Current)
	case selfupdate.OutcomeUpdated:
		d.say("Updated %s from %s to %s. A running service switches to it at its next restart.", d.Updater.Executable, d.Updater.Current, check.Latest)
	case selfupdate.OutcomeFailed:
		return errors.New(check.Error)
	}
	return nil
}

func (d *Daemon) reportUpdates() {
	if d.Updater == nil {
		return
	}

	current := d.Updater.Current
	if _, release := selfupdate.ParseVersion(current); !release {
		d.say("Version %s, a development build that does not update itself.", current)
		return
	}
	d.say("Version %s.", current)

	check, found, err := selfupdate.LastCheck(d.Updater.StatePath)
	switch {
	case err != nil:
		d.say("Last update check unreadable: %v.", err)
	case !found:
		d.say("No update check yet.")
	case check.Outcome == selfupdate.OutcomeFailed:
		d.say("Last update check %s failed: %s.", check.At.Local().Format("2006-01-02 15:04"), check.Error)
	default:
		d.say("Last update check %s: %s.", check.At.Local().Format("2006-01-02 15:04"), describeCheck(check))
	}

	switch {
	case d.autoUpdateOff():
		d.say("Automatic updates are off (autoUpdate is false in %s).", d.Settings.Path())
	case d.hasInstalledService():
		d.say("The installed service checks for a newer release about every hour.")
	default:
		d.say("Only an installed service updates itself; run `bench-daemon update` to update this binary.")
	}
}

// hasInstalledService says whether the bench has a service installed in either
// mode, agent or headless; both run with service.ManagedVariable and update
// themselves.
func (d *Daemon) hasInstalledService() bool {
	installer := d.installedService()
	return installer != nil && installer.Installed()
}

func describeCheck(check selfupdate.Check) string {
	switch check.Outcome {
	case selfupdate.OutcomeAvailable:
		return fmt.Sprintf("version %s is available", check.Latest)
	case selfupdate.OutcomeUpdated:
		return fmt.Sprintf("updated to %s", check.Latest)
	default:
		return fmt.Sprintf("version %s is the latest", check.Latest)
	}
}
