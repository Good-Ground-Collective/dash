package keychain

import (
	"fmt"
	"runtime"
)

const headlessLinuxIssue = "https://github.com/Good-Ground-Collective/dash/issues/329"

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

// Error explains what is missing and, on Linux, where headless support is tracked.
func (e *UnavailableError) Error() string {
	if e.OS == "linux" {
		return fmt.Sprintf(
			"no Secret Service is running, or its keyring is locked, so the bench key has nowhere safe to live (headless Linux servers are not supported yet, see %s): %v",
			headlessLinuxIssue, e.Cause,
		)
	}
	return fmt.Sprintf("the system keychain refused the bench key a place to live (a locked login keychain, as over SSH, does this): %v", e.Cause)
}

// Unwrap returns the error the secret store reported.
func (e *UnavailableError) Unwrap() error { return e.Cause }
