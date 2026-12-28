package sandbox

import (
	"context"
	"errors"
	"fmt"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

// The failure codes a task ends with when its stack cannot be built for a
// reason of the repository's or of an image.
const (
	CodeImageFailed      = "sandbox_image_failed"
	CodeServiceUnhealthy = "sandbox_service_unhealthy"
	CodeStackFileInvalid = "stack_file_invalid"
	// CodeNetworkFailed is how a boxed task fails that could not be cut off
	// from this machine and the local network.
	CodeNetworkFailed = "sandbox_network_failed"
)

var (
	// ErrNoBaseNamed means a development build was given no base image.
	ErrNoBaseNamed = errors.New("this is a development build")

	// ErrBaseUnavailable is matched when the Dash base image of this daemon
	// cannot be had, which is not the fault of any repository.
	ErrBaseUnavailable = errors.New("the sandbox base image is not available")

	// ErrRemoving is matched when a service is asked of a stack that is being
	// removed.
	ErrRemoving = errors.New("the task's stack is being removed")

	// ErrAlreadyRunning is matched when a service is added whose container
	// runs.
	ErrAlreadyRunning = errors.New("the service is already running")

	// ErrNotHealthy is matched when a service's container was started and did
	// not become healthy.
	ErrNotHealthy = errors.New("the service did not become healthy")

	errReservedName = errors.New("names under " + cacheRepository + " are kept for the images the daemon builds, so they are not pulled")

	errLimitDiscarded = errors.New("the container engine discarded a resource limit, so nothing was run")

	errCreate = errors.New("the container could not be created")
)

// creationError is a container the engine would not create.
type creationError struct{ cause error }

// Error implements error.
func (e *creationError) Error() string { return errCreate.Error() + ": " + e.cause.Error() }

// Unwrap answers what the engine said.
func (e *creationError) Unwrap() error { return e.cause }

// Is matches errCreate.
func (e *creationError) Is(target error) bool { return target == errCreate }

// Error is why a stack could not be built. Its message can name a
// service, holds no environment value of the stack file and is fit to report.
type Error struct {
	// Code is one of the failure codes, or empty for a failure of the bench or
	// its engine.
	Code    string
	Message string

	cause error
}

// Error implements error.
func (e *Error) Error() string { return e.Message }

// Unwrap answers what caused the failure.
func (e *Error) Unwrap() error { return e.cause }

// engineFault says whether err is the engine's or the daemon's doing, and not
// that of what was asked of it.
func engineFault(err error) bool {
	return errors.Is(err, docker.ErrUnavailable) || errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded)
}

// imageFailure is the failure of a pull or a build, with the engine's own
// message.
func imageFailure(what string, err error) *Error {
	code := CodeImageFailed
	if engineFault(err) && !errors.Is(err, ErrBaseUnavailable) {
		code = ""
	}
	return &Error{Code: code, Message: fmt.Sprintf("%s: %v", what, err), cause: err}
}

// quietImageFailure is imageFailure for an image the stack file names, whose
// name the engine's message would repeat.
func quietImageFailure(what string, err error) *Error {
	failure := imageFailure(what, err)
	failure.Message = what
	if errors.Is(err, errReservedName) {
		failure.Message += ": " + errReservedName.Error()
	}
	return failure
}

// serviceFailure is the failure of a service to start or become healthy. The
// engine's message is left out, since it can repeat the service's command.
func serviceFailure(service, what string, err error) *Error {
	code := CodeServiceUnhealthy
	if err != nil && engineFault(err) {
		code = ""
	}
	return &Error{Code: code, Message: fmt.Sprintf("service %s %s", service, what), cause: err}
}

// notHealthy is the serviceFailure of a service that was started and did not
// become healthy.
func notHealthy(service, what string) *Error {
	failure := serviceFailure(service, what, nil)
	failure.cause = ErrNotHealthy
	return failure
}
