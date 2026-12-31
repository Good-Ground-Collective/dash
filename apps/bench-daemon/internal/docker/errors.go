package docker

import (
	"errors"
	"fmt"
	"strings"
)

var (
	// ErrNotFound is matched when the engine has no such object, which a caller
	// removing one can ignore.
	ErrNotFound = errors.New("no such object")

	// ErrConflict is matched when the object's state or name stands in the way.
	ErrConflict = errors.New("conflict")

	// ErrUnavailable is matched when no engine is listening or the connection
	// to it failed.
	ErrUnavailable = errors.New("container engine unavailable")

	// ErrPermissionDenied is matched, with ErrUnavailable, when this user may
	// not open the engine's socket.
	ErrPermissionDenied = errors.New("no permission to open the container engine's socket")

	// ErrMount is matched when the engine refused a call over something it was
	// to mount, as when it cannot see a folder or may not read it.
	ErrMount = errors.New("the container engine could not mount a folder")

	// ErrNoLabels is matched when a list or prune is refused because its label
	// filter would match more than its caller's own objects.
	ErrNoLabels = errors.New("no label filter")

	// ErrInvalidName is matched when a name, ID or image reference is refused
	// before the engine is called.
	ErrInvalidName = errors.New("invalid name")

	// ErrEngineTooOld is matched when the engine's API is older than the one
	// this package speaks.
	ErrEngineTooOld = errors.New("container engine too old")

	// ErrEngineTooNew is matched when the engine no longer serves the API this
	// package speaks.
	ErrEngineTooNew = errors.New("container engine too new")

	// ErrUnboundedPrune is matched when a build cache prune is refused because
	// nothing would limit what it removes.
	ErrUnboundedPrune = errors.New("unbounded prune")

	// ErrForeignEngine is matched when a call is refused because the engine is
	// not Docker's own and might ignore its limits.
	ErrForeignEngine = errors.New("not Docker's engine")
)

// Error is a call that failed. Its text never holds a socket path, a URL the
// call was sent to, or a value of an environment variable or build argument.
// errors.Is matches it against this package's sentinels and, when the call's
// context ended it, context.Canceled or context.DeadlineExceeded.
type Error struct {
	// Op is what was being done, such as "create container".
	Op string
	// Status is the HTTP status the engine refused the call with, or 0.
	Status int
	// Message is the engine's own message, masked and cut to size, or what went
	// wrong on the way to it.
	Message string

	causes []error
}

// Error implements error.
func (e *Error) Error() string {
	var text strings.Builder
	fmt.Fprintf(&text, "docker: %s", e.Op)
	if e.Message != "" {
		fmt.Fprintf(&text, ": %s", e.Message)
	}
	if e.Status != 0 {
		fmt.Fprintf(&text, " (status %d)", e.Status)
	}
	return text.String()
}

// Unwrap answers what errors.Is matches the error against.
func (e *Error) Unwrap() []error { return e.causes }
