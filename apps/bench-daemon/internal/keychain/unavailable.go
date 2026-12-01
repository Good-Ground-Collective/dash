package keychain

import (
	"fmt"
	"runtime"
)

// UnavailableError means the operating system has no secret store to keep the
// key in, or one that refuses to use it. On Linux that is a machine with no
// Secret Service running, such as a headless server, or one whose keyring is
// locked.
type UnavailableError struct {
	OS    string
	Cause error
}

func newUnavailableError(cause error) *UnavailableError {
	return &UnavailableError{OS: runtime.GOOS, Cause: cause}
}

// Error explains what is missing. On Linux the keystore package adds the ways
// to keep the key without a Secret Service.
func (e *UnavailableError) Error() string {
	if e.OS == "linux" {
		return fmt.Sprintf(
			"no Secret Service is running, or its keyring is locked: %v",
			e.Cause,
		)
	}
	return fmt.Sprintf("the system keychain refused the bench key a place to live (a locked login keychain, as over SSH, does this): %v", e.Cause)
}

// Unwrap returns the error the secret store reported.
func (e *UnavailableError) Unwrap() error { return e.Cause }
