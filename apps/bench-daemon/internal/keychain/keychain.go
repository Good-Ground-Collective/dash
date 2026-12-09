// Package keychain keeps the bench's API key in the operating system's secret
// store: the macOS Keychain, or the Secret Service on Linux. The key lives
// nowhere else.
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
// store. Its zero value is ready to use.
type Keychain struct{}

// Location describes where the key is, for status and pairing messages.
func (Keychain) Location() string {
	if runtime.GOOS == "linux" {
		return "in the system keychain (Secret Service)"
	}
	return "in the system keychain"
}

// SaveProbe writes a throwaway test item under the daemon's service. It
// returns an *UnavailableError when the secret store refuses the write, as a
// locked login keychain does over SSH.
func (Keychain) SaveProbe(_ context.Context) error {
	if err := keyring.Set(Service, probeAccount, "probe"); err != nil {
		return newUnavailableError(err)
	}
	return nil
}

// DeleteProbe removes the test item SaveProbe wrote. It returns an
// *UnavailableError when the secret store refuses the delete.
func (Keychain) DeleteProbe(_ context.Context) error {
	err := keyring.Delete(Service, probeAccount)
	if err == nil || errors.Is(err, keyring.ErrNotFound) {
		return nil
	}
	return newUnavailableError(err)
}

// Key returns the stored key, or ErrNoKey when the bench is not paired.
func (Keychain) Key(_ context.Context) (string, error) {
	key, err := keyring.Get(Service, keyAccount)
	if errors.Is(err, keyring.ErrNotFound) {
		return "", ErrNoKey
	}
	if isLocked(err) {
		return "", fmt.Errorf("read the bench key from the keychain: %w (%w)", ErrLocked, err)
	}
	if err != nil {
		return "", fmt.Errorf("read the bench key from the keychain: %w", err)
	}
	return key, nil
}

// SaveKey stores the key, replacing any key already there.
func (Keychain) SaveKey(_ context.Context, key string) error {
	if err := keyring.Set(Service, keyAccount, key); err != nil {
		return fmt.Errorf("save the bench key to the keychain: %w", err)
	}
	return nil
}

// DeleteKey removes the key, or returns ErrNoKey when there was none.
func (Keychain) DeleteKey(_ context.Context) error {
	err := keyring.Delete(Service, keyAccount)
	if errors.Is(err, keyring.ErrNotFound) {
		return ErrNoKey
	}
	if err != nil {
		return fmt.Errorf("delete the bench key from the keychain: %w", err)
	}
	return nil
}

func isLocked(err error) bool {
	var exit interface{ ExitCode() int }
	return errors.As(err, &exit) && exit.ExitCode() == lockedExitCode
}
