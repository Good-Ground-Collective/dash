// Package runscope says what, of the files a task run leaves in its own state
// folders, is sent under the run's name. A run in a container can write any
// name in them, so only what names one of its own sessions is taken.
package runscope

import (
	"encoding/json"
	"slices"
	"strings"
	"unicode"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// Scope is whose files a run's are. The zero value is a run on the host, whose
// files are all taken.
type Scope struct {
	// Boxed says the run works in a container, so only what names one of its
	// sessions is taken.
	Boxed bool

	// TaskID is the run's task.
	TaskID string

	// Sessions are the sessions bound to the run.
	Sessions []string
}

// Waiting says the run has no session yet, so nothing of its is taken and
// nothing is refused: early files wait.
func (s Scope) Waiting() bool { return s.Boxed && len(s.Sessions) == 0 }

// HasStem says whether the files of the session folder or outbox file called
// stem may be looked into.
func (s Scope) HasStem(stem string) bool {
	return !s.Boxed || slices.ContainsFunc(s.Sessions, func(session string) bool { return standards.SessionStem(session) == stem })
}

// AdmitsEnvelope says whether the mailbox envelope names one of the run's
// sessions.
func (s Scope) AdmitsEnvelope(envelope []byte) bool {
	if !s.Boxed {
		return true
	}
	payload, ok := payloadOf(envelope)
	return ok && s.holds(payload["sessionId"])
}

// AdmitsHeartbeat says whether the heartbeat names one of the run's sessions,
// and no task but the run's.
func (s Scope) AdmitsHeartbeat(heartbeat []byte) bool {
	if !s.Boxed {
		return true
	}
	payload, ok := payloadOf(heartbeat)
	if !ok || !s.holds(payload["sessionId"]) {
		return false
	}
	task, named := payload["taskId"]
	if !named {
		return true
	}
	taskID, ok := textOf(task)
	return ok && taskID == s.TaskID
}

func (s Scope) holds(value json.RawMessage) bool {
	session, ok := textOf(value)
	return ok && slices.Contains(s.Sessions, session)
}

// payloadOf reads the message's payload as Mission Control does: names are
// exact and the last of two the same wins. A message with two names that differ
// only in case is not read at all, since the daemon's own readers match names
// whatever their case and would take the other one.
func payloadOf(message []byte) (map[string]json.RawMessage, bool) {
	envelope, ok := objectOf(message)
	if !ok {
		return nil, false
	}
	return objectOf(envelope["payload"])
}

func objectOf(value json.RawMessage) (map[string]json.RawMessage, bool) {
	var object map[string]json.RawMessage
	if err := json.Unmarshal(value, &object); err != nil || object == nil {
		return nil, false
	}
	names := make(map[string]struct{}, len(object))
	for name := range object {
		names[folded(name)] = struct{}{}
	}
	if len(names) < len(object) {
		return nil, false
	}
	return object, true
}

// folded is one form of every name that differs from name only in case, as
// strings.EqualFold and encoding/json match them: each rune becomes the least of
// those it folds to.
func folded(name string) string {
	return strings.Map(func(r rune) rune {
		next := unicode.SimpleFold(r)
		for next > r {
			r, next = next, unicode.SimpleFold(next)
		}
		return next
	}, name)
}

func textOf(value json.RawMessage) (string, bool) {
	var text *string
	if err := json.Unmarshal(value, &text); err != nil || text == nil {
		return "", false
	}
	return *text, true
}
