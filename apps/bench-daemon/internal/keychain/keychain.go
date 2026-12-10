// Package keychain keeps the bench's API key in the operating system's secret
// store: the macOS login keychain, or the Secret Service on Linux. Package
// keystore decides when the key lives elsewhere instead.
package keychain

import (
	"context"
	"errors"
	"fmt"
	"runtime"

	"github.com/zalando/go-keyring"
)

const (
	// Service is the one service name the key is stored under.
	Service = "dash-bench-daemon"

	keyAccount   = "bench-api-key"
	probeAccount = "availability-probe"
)

// ErrNoKey means the bench has no key stored, so it is not paired.
var ErrNoKey = errors.New("no bench key is stored")

// UnlockCommand is what a person runs, over SSH if need be, to unlock the
// login keychain after a reboot so the daemon can read the bench key.
const UnlockCommand = "security unlock-keychain ~/Library/Keychains/login.keychain-db"

// lockedExitCode is the status `security` exits with when the keychain is
// locked and nobody is there to unlock it (errSecInteractionNotAllowed).
const lockedExitCode = 36

// ErrLocked means the login keychain is locked, so the bench key cannot be
// read until someone unlocks it.
var ErrLocked = errors.New("the login keychain is locked; unlock it with `" + UnlockCommand + "`")

// Keychain reads and writes the bench key in the operating system's secret
// store: the login keychain by path on macOS, go-keyring elsewhere. Its zero
// value is ready to use, but on macOS it searches the default keychain search
// list, which a LaunchDaemon cannot see the login keychain through, so callers
// build it with New.
type Keychain struct {
	// goos names the operating system whose store to use. Empty means the one
	// the program runs on.
	goos string

	// mac is the macOS login keychain, used on darwin.
	mac macKeychain
}

// New returns the Keychain for the operating system the program runs on. On
// macOS it keeps the key in the login keychain under home, or in the default
// search list when home has none.
func New(home string) Keychain {
	return Keychain{mac: macKeychain{home: home}}
}

func (k Keychain) onMac() bool {
	goos := k.goos
	if goos == "" {
		goos = runtime.GOOS
	}
	return goos == "darwin"
}

// Location describes where the key is, for status and pairing messages.
func (k Keychain) Location() string {
	if k.onMac() {
		return k.mac.location()
	}
	return "in the system keychain (Secret Service)"
}

// SaveProbe writes a throwaway test item under the daemon's service. It
// returns an *UnavailableError when the secret store refuses the write, as a
// locked login keychain does over SSH.
func (k Keychain) SaveProbe(ctx context.Context) error {
	if err := k.set(ctx, probeAccount, "probe"); err != nil {
		return newUnavailableError(err)
	}
	return nil
}

// DeleteProbe removes the test item SaveProbe wrote. It returns an
// *UnavailableError when the secret store refuses the delete.
func (k Keychain) DeleteProbe(ctx context.Context) error {
	err := k.remove(ctx, probeAccount)
	if err == nil || errors.Is(err, ErrNoKey) {
		return nil
	}
	return newUnavailableError(err)
}

// Key returns the stored key, or ErrNoKey when the bench is not paired.
func (k Keychain) Key(ctx context.Context) (string, error) {
	key, err := k.get(ctx, keyAccount)
	if errors.Is(err, ErrNoKey) {
		return "", ErrNoKey
	}
	if isLocked(err) && !errors.Is(err, ErrLocked) {
		return "", fmt.Errorf("read the bench key from the keychain: %w (%w)", ErrLocked, err)
	}
	if err != nil {
		return "", fmt.Errorf("read the bench key from the keychain: %w", err)
	}
	return key, nil
}

// SaveKey stores the key, replacing any key already there.
func (k Keychain) SaveKey(ctx context.Context, key string) error {
	if err := k.set(ctx, keyAccount, key); err != nil {
		return fmt.Errorf("save the bench key to the keychain: %w", err)
	}
	return nil
}

// DeleteKey removes the key, or returns ErrNoKey when there was none.
func (k Keychain) DeleteKey(ctx context.Context) error {
	err := k.remove(ctx, keyAccount)
	if errors.Is(err, ErrNoKey) {
		return ErrNoKey
	}
	if err != nil {
		return fmt.Errorf("delete the bench key from the keychain: %w", err)
	}
	return nil
}

func (k Keychain) get(ctx context.Context, account string) (string, error) {
	if k.onMac() {
		return k.mac.get(ctx, account)
	}
	value, err := keyring.Get(Service, account)
	if errors.Is(err, keyring.ErrNotFound) {
		return "", ErrNoKey
	}
	return value, err
}

func (k Keychain) set(ctx context.Context, account, value string) error {
	if k.onMac() {
		return k.mac.set(ctx, account, value)
	}
	return keyring.Set(Service, account, value)
}

func (k Keychain) remove(ctx context.Context, account string) error {
	if k.onMac() {
		return k.mac.remove(ctx, account)
	}
	err := keyring.Delete(Service, account)
	if errors.Is(err, keyring.ErrNotFound) {
		return ErrNoKey
	}
	return err
}

func isLocked(err error) bool {
	var exit interface{ ExitCode() int }
	return errors.As(err, &exit) && exit.ExitCode() == lockedExitCode
}
