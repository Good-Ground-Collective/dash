package keystore

import "fmt"

// UnavailableError means this machine has neither a usable system keychain nor
// systemd-creds, so the bench key has nowhere safe to live.
type UnavailableError struct {
	Keychain    error
	Credentials error
}

// Error names both ways to give a headless Linux machine a place for the key.
func (e *UnavailableError) Error() string {
	return fmt.Sprintf(`the bench key has nowhere safe to live on this machine; set up one of these and pair again.

Option 1, gnome-keyring (a Secret Service, run headless):
  needs gnome-keyring and dbus-user-session, with the keyring unlocked on the user's systemd bus ($XDG_RUNTIME_DIR/bus), the bus the installed service uses:
    enable lingering (`+"`loginctl enable-linger`"+`) so that bus stays up,
    unlock the keyring on that bus, then run `+"`bench-daemon pair`"+` and `+"`bench-daemon install`"+` from that shell.
  the keyring must be unlocked again after every reboot, or the service cannot read the key.

Option 2, systemd-creds:
  needs systemd 256 or newer, which can encrypt per-user credentials without root; check with `+"`systemd-creds --version`"+`.

The Secret Service said: %v
systemd-creds said: %v`, e.Keychain, e.Credentials)
}

// Unwrap returns what each store reported.
func (e *UnavailableError) Unwrap() []error { return []error{e.Keychain, e.Credentials} }
