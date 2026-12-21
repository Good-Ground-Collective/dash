package command

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/settings"
)

// Install sets the daemon up as a service of the operating system that starts
// at login or boot and is restarted if it exits, and then starts it. It
// refuses when the bench is not paired, because a service that cannot connect
// would only fail in a loop. It also records, in the hooks' state directory,
// that the service is installed, which makes the daemon the only sender of the
// bench's heartbeats: the hooks start no relay, even while the daemon is
// stopped, and heartbeats wait in the outbox for it. Unless noTasks is set, it
// first checks that Node, the claude CLI and git are installed and records where
// they are, and fails naming each one that is missing or too old. With dryRun it
// prints what it would write and run and changes nothing.
func (d *Daemon) Install(ctx context.Context, dryRun, noTasks bool) error {
	if d.Service == nil {
		return d.serviceUnavailable()
	}
	return d.install(ctx, d.Service, dryRun, noTasks)
}

// InstallHeadless is Install for a bench that must keep reporting with nobody
// logged in: on macOS it installs a LaunchDaemon that runs as the user, which
// only root can do, and replaces a LaunchAgent. The bench key stays in the
// user's login keychain, which a LaunchDaemon cannot reach, so before it
// changes anything the install moves the key into a file only the user can read
// and deletes the keychain item. A locked keychain stops the install; the
// error says how to unlock it. A key already in the file is left alone.
func (d *Daemon) InstallHeadless(ctx context.Context, dryRun, noTasks bool) error {
	if d.HeadlessService == nil {
		if d.Service == nil {
			return d.serviceUnavailable()
		}
		return service.ErrHeadlessUnsupported
	}

	installer := *d.HeadlessService
	installer.Prepare = func(ctx context.Context, dryRun bool) error {
		return d.moveKeyToFile(ctx, &installer, dryRun)
	}
	return d.install(ctx, &installer, dryRun, noTasks)
}

func (d *Daemon) install(ctx context.Context, installer *service.Installer, dryRun, noTasks bool) error {
	err := d.checkPaired(ctx, installer)
	if errors.Is(err, ErrNotPaired) {
		d.say("Not paired. Run `bench-daemon pair --api-url <url>` before installing the service.")
		return err
	}
	if err != nil {
		return err
	}
	if err := d.recordToolchain(ctx, installer, dryRun, noTasks); err != nil {
		return err
	}
	if err := installer.Install(ctx, dryRun); err != nil {
		return err
	}
	return d.markServiceInstalled(installer, dryRun)
}

// checkPaired refuses an install on a bench that is not paired. An install
// that root performs for the user, which every headless install is and an
// agent install under sudo can be, cannot read the user's keychain from here,
// so it checks only that the pairing is saved.
func (d *Daemon) checkPaired(ctx context.Context, installer *service.Installer) error {
	_, forUser := installer.Definition.Ownership()
	if !forUser || (!installer.Definition.RequiresRoot() && !installer.AsRoot()) {
		_, err := d.loadPairedBench(ctx)
		return err
	}

	_, err := d.Settings.Load()
	if errors.Is(err, settings.ErrNotConfigured) {
		return ErrNotPaired
	}
	return err
}

// Uninstall stops the service and removes what Install wrote, including the
// marker that keeps the hooks' relay off, so the relay sends again. It leaves
// the pairing alone; `unpair` removes that. A headless service needs root to
// remove. With dryRun it prints what it would run and remove and changes
// nothing.
func (d *Daemon) Uninstall(ctx context.Context, dryRun bool) error {
	installer := d.serviceToUninstall()
	if installer == nil {
		return d.serviceUnavailable()
	}
	if err := installer.Uninstall(ctx, dryRun); err != nil {
		return err
	}
	return d.clearServiceMarker(dryRun)
}

// serviceToUninstall is installedService, except that a headless service file
// that cannot be read is not taken for an absent one when this account has no
// agent installed: its Uninstall refuses.
func (d *Daemon) serviceToUninstall() *service.Installer {
	noAgent := d.Service == nil || !d.Service.Installed()
	if noAgent && d.HeadlessService != nil && errors.Is(d.HeadlessService.Conflict(), service.ErrUnitUnreadable) {
		return d.HeadlessService
	}
	return d.installedService()
}

func (d *Daemon) markServiceInstalled(installer *service.Installer, dryRun bool) error {
	if d.HooksState.Root == "" {
		return nil
	}
	if dryRun {
		d.say("Would write %s, so the hooks leave sending heartbeats to the daemon.", d.HooksState.ServiceMarker())
		return nil
	}
	created := missingDirectories(d.HooksState.Root)
	if err := d.HooksState.MarkServiceInstalled(installer.Definition.UnitPath()); err != nil {
		return fmt.Errorf("tell the hooks the service is installed: %w", err)
	}
	if err := installer.HandToUser(false, append(created, d.HooksState.ServiceMarker())...); err != nil {
		return err
	}
	d.say("Wrote %s. The hooks' own relay is off while the service is installed.", d.HooksState.ServiceMarker())
	return nil
}

// missingDirectories lists directory and each of its ancestors that does not
// exist yet, outermost first: the directories creating directory will create.
func missingDirectories(directory string) []string {
	var missing []string
	for path := filepath.Clean(directory); ; path = filepath.Dir(path) {
		if _, err := os.Lstat(path); err == nil || filepath.Dir(path) == path {
			break
		}
		missing = append([]string{path}, missing...)
	}
	return missing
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
