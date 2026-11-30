package command

import (
	"context"
	"errors"
)

// Install sets the daemon up as a service of the operating system that starts
// at login or boot and is restarted if it exits, and then starts it. It
// refuses when the bench is not paired, because a service that cannot connect
// would only fail in a loop. With dryRun it prints what it would write and
// run and changes nothing.
func (d *Daemon) Install(ctx context.Context, dryRun bool) error {
	_, err := d.loadPairedBench()
	if errors.Is(err, ErrNotPaired) {
		d.say("Not paired. Run `bench-daemon pair --api-url <url>` before installing the service.")
		return err
	}
	if err != nil {
		return err
	}
	if d.Service == nil {
		return d.serviceUnavailable()
	}
	return d.Service.Install(ctx, dryRun)
}

// Uninstall stops the service and removes what Install wrote. It leaves the
// pairing alone; `unpair` removes that. With dryRun it prints what it would
// run and remove and changes nothing.
func (d *Daemon) Uninstall(ctx context.Context, dryRun bool) error {
	if d.Service == nil {
		return d.serviceUnavailable()
	}
	return d.Service.Uninstall(ctx, dryRun)
}
