package service

import (
	"errors"
	"fmt"
	"os/user"
)

// ErrSudoUserMismatch means SUDO_UID and SUDO_USER name different accounts,
// so the account the service is for cannot be told.
var ErrSudoUserMismatch = errors.New("SUDO_UID and SUDO_USER name different accounts")

// Invoker finds the account a service is defined for. Its fields are the
// operating system calls it needs, so a test can answer them.
type Invoker struct {
	// Getenv reads the environment.
	Getenv func(string) string

	// EUID is the effective user id of the process.
	EUID int

	// LookupID finds an account by numeric id.
	LookupID func(string) (*user.User, error)

	// Current finds the account the process runs as.
	Current func() (*user.User, error)
}

// Account is the account the service belongs to: the user who ran sudo when
// the process is root under sudo, because under sudo the current user is root
// and a service defined for root would read root's keychain and home, and
// otherwise the current user.
func (i Invoker) Account() (*user.User, error) {
	sudoUID := i.Getenv("SUDO_UID")
	if i.EUID != 0 || sudoUID == "" {
		return i.current()
	}

	invoking, err := i.LookupID(sudoUID)
	if err != nil {
		return nil, fmt.Errorf("look up the user who ran sudo (SUDO_UID %s): %w", sudoUID, err)
	}
	if named := i.Getenv("SUDO_USER"); named != "" && named != invoking.Username {
		return nil, fmt.Errorf("%w: SUDO_UID %s is %q and SUDO_USER is %q", ErrSudoUserMismatch, sudoUID, invoking.Username, named)
	}
	return invoking, nil
}

func (i Invoker) current() (*user.User, error) {
	current, err := i.Current()
	if err != nil {
		return nil, fmt.Errorf("resolve the current user: %w", err)
	}
	return current, nil
}
