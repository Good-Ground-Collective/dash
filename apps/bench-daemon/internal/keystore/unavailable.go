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
  install gnome-keyring and dbus-user-session, then start the keyring unlocked inside the user's session bus, for example
    dbus-run-session -- sh -c 'printf %%s "$KEYRING_PASSWORD" | gnome-keyring-daemon --unlock --components=secrets && bench-daemon pair --api-url <url>'
  the installed service must see that same unlocked keyring, so run it in that session bus too.

Option 2, systemd-creds:
  needs systemd 256 or newer, which can encrypt per-user credentials without root; check with `+"`systemd-creds --version`"+`.

The Secret Service said: %v
systemd-creds said: %v`, e.Keychain, e.Credentials)
}

// Unwrap returns what each store reported.
func (e *UnavailableError) Unwrap() []error { return []error{e.Keychain, e.Credentials} }
