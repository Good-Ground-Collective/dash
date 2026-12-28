package servicerequests

import (
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"strconv"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/messageid"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	reasonUnknownService = "unknown-service"
	reasonAlreadyRunning = "already-running"
	reasonStartFailed    = "start-failed"
	reasonNotBoxed       = "not-boxed"
	reasonTooMany        = "too-many"
	reasonInvalidRequest = "invalid-request"
)

// refusal is why a request is refused. Its issue is one of the fixed texts
// below, which holds nothing of a request, an engine or the bench but the name
// and address of a service the bench knows.
type refusal struct {
	reason string
	issue  string
}

var (
	unknownService = refusal{reasonUnknownService, "No service of that name can be added to this task."}
	invalidRequest = refusal{reasonInvalidRequest, "The request is not a service request the bench can read."}
)

// notBoxed refuses a run with no stack. name is empty for a service the bench
// does not know.
func notBoxed(name string) refusal {
	if name == "" {
		name = "a service"
	}
	return refusal{reasonNotBoxed, fmt.Sprintf("This task does not run in a container of its own, so %s cannot be added to it.", name)}
}

func address(service standards.StackService) string {
	return net.JoinHostPort(service.Name, strconv.Itoa(service.Port))
}

func alreadyRunning(service standards.StackService) refusal {
	return refusal{reasonAlreadyRunning, fmt.Sprintf("%s is already running and answers at %s.", service.Name, address(service))}
}

func tooManyServices(name string) refusal {
	return refusal{reasonTooMany, fmt.Sprintf("%s was not started: this task already has %d added services running or starting.", name, maxAdded)}
}

func tooManyStarts(name string) refusal {
	return refusal{reasonTooMany, fmt.Sprintf("%s was not started: this run has already tried to start %d services.", name, maxStarts)}
}

func tooManyWaiting(name string) refusal {
	return refusal{reasonTooMany, fmt.Sprintf("%s is still starting, and too many requests already wait for a service.", name)}
}

// startFailed tells apart an image that could not be pulled, a service that did
// not become healthy and a fault of the bench, without repeating the error.
func startFailed(name string, err error) refusal {
	what := "the bench could not start it"
	var failure *sandbox.Error
	switch {
	case errors.Is(err, sandbox.ErrNotHealthy):
		what = "it did not become healthy"
	case errors.As(err, &failure) && failure.Code == sandbox.CodeImageFailed && !errors.Is(err, sandbox.ErrBaseUnavailable):
		what = "its image could not be pulled"
	}
	return refusal{reasonStartFailed, fmt.Sprintf("%s was not started: %s.", name, what)}
}

func (r refusal) payload() standards.SandboxServiceReplyV1Payload {
	return standards.SandboxServiceReplyV1Payload{
		Outcome: standards.SandboxServiceReplyV1PayloadOutcomeRefused,
		Reason:  &r.reason,
		Issues:  []standards.SandboxServiceReplyV1PayloadIssuesElem{{Message: r.issue}},
	}
}

func started(service standards.StackService) standards.SandboxServiceReplyV1Payload {
	return standards.SandboxServiceReplyV1Payload{
		Outcome: standards.SandboxServiceReplyV1PayloadOutcomeStarted,
		Host:    &service.Name,
		Port:    &service.Port,
	}
}

func encodeReply(payload standards.SandboxServiceReplyV1Payload) ([]byte, error) {
	return json.Marshal(standards.SandboxServiceReplyV1{
		SchemaVersion: standards.SandboxServiceReplyV1Version,
		Kind:          "sandbox.service-reply",
		ID:            messageid.New(),
		EmittedAt:     time.Now().UTC(),
		Payload:       payload,
	})
}
