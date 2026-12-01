package command

import (
	"context"
	"errors"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
)

// Unpair removes the key from whichever store holds it, and the config file, so this
// machine no longer holds anything that identifies the bench. It does not
// revoke the key in Dash.
func (d *Daemon) Unpair(ctx context.Context) error {
	err := d.Keys.DeleteKey(ctx)
	if err != nil && !errors.Is(err, keychain.ErrNoKey) {
		return err
	}
	if err := d.Settings.Remove(); err != nil {
		return err
	}

	d.say("Unpaired. The key is gone from this machine; revoke it in Dash too if the bench is retired.")
	return nil
}
