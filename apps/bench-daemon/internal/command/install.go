package command

import (
	"context"
	"errors"
	"fmt"
	"os"
)

// Install sets the daemon up as a service of the operating system that starts
// at login or boot and is restarted if it exits, and then starts it. It
// refuses when the bench is not paired, because a service that cannot connect
// would only fail in a loop. It also records, in the hooks' state directory,
// that the service is installed, which makes the daemon the only sender of the
// bench's heartbeats: the hooks start no relay, even while the daemon is
// stopped, and heartbeats wait in the outbox for it. With dryRun it prints what
// it would write and run and changes nothing.
func (d *Daemon) Install(ctx context.Context, dryRun bool) error {
	_, err := d.loadPairedBench(ctx)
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
	if err := d.Service.Install(ctx, dryRun); err != nil {
		return err
	}
	return d.markServiceInstalled(dryRun)
}

// Uninstall stops the service and removes what Install wrote, including the
// marker that keeps the hooks' relay off, so the relay sends again. It leaves
// the pairing alone; `unpair` removes that. With dryRun it prints what it would
// run and remove and changes nothing.
func (d *Daemon) Uninstall(ctx context.Context, dryRun bool) error {
	if d.Service == nil {
		return d.serviceUnavailable()
	}
	if err := d.Service.Uninstall(ctx, dryRun); err != nil {
		return err
	}
	return d.clearServiceMarker(dryRun)
}

func (d *Daemon) markServiceInstalled(dryRun bool) error {
	if d.HooksState.Root == "" {
		return nil
	}
	if dryRun {
		d.say("Would write %s, so the hooks leave sending heartbeats to the daemon.", d.HooksState.ServiceMarker())
		return nil
	}
	if err := d.HooksState.MarkServiceInstalled(d.Service.Definition.UnitPath()); err != nil {
		return fmt.Errorf("tell the hooks the service is installed: %w", err)
	}
	d.say("Wrote %s. The hooks' own relay is off while the service is installed.", d.HooksState.ServiceMarker())
	return nil
}

func (d *Daemon) clearServiceMarker(dryRun bool) error {
	if d.HooksState.Root == "" {
		return nil
	}
	if _, err := os.Stat(d.HooksState.ServiceMarker()); err != nil {
		return nil
	}
	if dryRun {
		d.say("Would remove %s, so the hooks' relay sends heartbeats again.", d.HooksState.ServiceMarker())
		return nil
	}
	if err := d.HooksState.ClearServiceMarker(); err != nil {
		return fmt.Errorf("tell the hooks the service is gone: %w", err)
	}
	d.say("Removed %s. The hooks' relay sends heartbeats again.", d.HooksState.ServiceMarker())
	return nil
}
