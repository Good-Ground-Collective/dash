package command

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
)

// moveKeyToFile is what a headless install does before it changes anything:
// the LaunchDaemon cannot read the login keychain, so the key moves into the
// key file, which stays with the user the daemon runs as. It copies the key,
// hands the file to the user, and only then deletes the keychain item, so a
// failed hand-over, or a failed delete, removes the copy and leaves the key
// in the keychain, so a re-run retries the whole move. A locked
// keychain stops the install with the unlock command and leaves the bench as
// it was.
// With dryRun it says what it would do and touches nothing.
func (d *Daemon) moveKeyToFile(ctx context.Context, installer *service.Installer, dryRun bool) error {
	if d.HeadlessKeys == nil {
		return nil
	}

	path := d.HeadlessKeys.FilePath()
	if dryRun {
		d.say("Would move the bench key from the login keychain to %s, unless it is already there.", path)
		return nil
	}

	created := missingDirectories(filepath.Dir(path))
	copied, err := d.HeadlessKeys.CopyToFile(ctx)
	if err != nil {
		return d.keyNotMoved(err)
	}

	if err := installer.HandToUser(false, append(created, path)...); err != nil {
		if copied {
			if discardErr := d.HeadlessKeys.DiscardFile(ctx); discardErr != nil {
				return errors.Join(err, discardErr)
			}
		}
		return err
	}
	if !copied {
		return nil
	}

	if err := d.HeadlessKeys.ForgetKeychainKey(ctx); err != nil {
		failure := fmt.Errorf("nothing was installed and the key is still in the login keychain: %w; run `%s` again", err, service.HeadlessInstallCommand)
		if discardErr := d.HeadlessKeys.DiscardFile(ctx); discardErr != nil {
			return errors.Join(failure, discardErr)
		}
		return failure
	}
	d.say("Moved the bench key from the login keychain to %s.", path)
	return nil
}

func (d *Daemon) keyNotMoved(err error) error {
	if errors.Is(err, keychain.ErrLocked) {
		return fmt.Errorf("nothing was installed and the key is still in the login keychain: %w; unlock it in this same shell, then run `%s` again", err, service.HeadlessInstallCommand)
	}
	if errors.Is(err, keychain.ErrNoKey) {
		d.say("Not paired. Run `bench-daemon pair --api-url <url>` before installing the service.")
		return ErrNotPaired
	}
	return fmt.Errorf("move the bench key out of the login keychain: %w", err)
}
