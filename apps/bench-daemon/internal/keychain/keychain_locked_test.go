package keychain

import (
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/zalando/go-keyring"
)

type exitStatus int

func (e exitStatus) Error() string { return fmt.Sprintf("exit status %d", int(e)) }

func (e exitStatus) ExitCode() int { return int(e) }

func TestKeyReportsALockedKeychainAsErrLocked(t *testing.T) {
	keyring.MockInitWithError(exitStatus(lockedExitCode))

	_, err := (Keychain{goos: "linux"}).Key(t.Context())

	if !errors.Is(err, ErrLocked) {
		t.Fatalf("Key() with security exiting %d = %v, want ErrLocked", lockedExitCode, err)
	}
	if !strings.Contains(err.Error(), UnlockCommand) {
		t.Errorf("Key() error = %q, want it to name %q", err, UnlockCommand)
	}
}

func TestKeyDoesNotCallOtherFailuresALockedKeychain(t *testing.T) {
	keyring.MockInitWithError(exitStatus(51))

	_, err := (Keychain{goos: "linux"}).Key(t.Context())

	if err == nil || errors.Is(err, ErrLocked) || errors.Is(err, ErrNoKey) {
		t.Errorf("Key() with security exiting 51 = %v, want a plain read failure", err)
	}
}
