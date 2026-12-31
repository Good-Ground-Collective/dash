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

	// Mission is the key of the mission the run's task was assigned, nil when it
	// was assigned none.
	Mission *standards.MissionScopeKey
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
// sessions, and no task but the run's. A boxed run's message that names another
// task, or a null one, is held without a refusal record: a tool copies the task
// id the run was given, so only a forged id is affected. An answer from a boxed
// run may only withdraw a question: nobody sits at its terminal, and an answer
// given there is kept as the owner's own decision for whatever mission the
// question names.
func (s Scope) AdmitsEnvelope(envelope []byte) bool {
	if !s.Boxed {
		return true
	}
	message, ok := objectOf(envelope)
	if !ok {
		return false
	}
	payload, ok := objectOf(message["payload"])
	if !ok || !s.holds(payload["sessionId"]) || !s.namesNoOtherTask(payload) {
		return false
	}
	if kind, _ := textOf(message["kind"]); kind != "agent.answer" {
		return true
	}
	outcome, ok := textOf(payload["outcome"])
	return ok && outcome == "withdrawn"
}

// MisfiledNote says whether the envelope is a mission note that a boxed run may
// not file, since it is for another mission than the one its task was assigned,
// read as Mission Control files it.
func (s Scope) MisfiledNote(envelope []byte) bool {
	if !s.Boxed {
		return false
	}
	message, ok := objectOf(envelope)
	if !ok {
		return false
	}
	switch kind, _ := textOf(message["kind"]); kind {
	case "mission.decision", "mission.problem", "mission.observation", "mission.handoff":
	default:
		return false
	}
	key, ok := noteKey(message["payload"])
	return !ok || s.Mission == nil || key != *s.Mission
}

func noteKey(value json.RawMessage) (standards.MissionScopeKey, bool) {
	payload, ok := objectOf(value)
	if !ok {
		return standards.MissionScopeKey{}, false
	}
	scope, ok := objectOf(payload["scope"])
	if !ok {
		return standards.MissionScopeKey{}, false
	}
	kind, hasKind := textOf(scope["kind"])
	id, hasID := textOf(scope["id"])
	repository, hasRepository := "", true
	if named, present := payload["repository"]; present {
		repository, hasRepository = textOf(named)
	}
	if !hasKind || !hasID || !hasRepository {
		return standards.MissionScopeKey{}, false
	}
	return standards.MissionScopeKeyOf(kind, id, repository)
}

// AdmitsHeartbeat says whether the heartbeat names one of the run's sessions,
// and no task but the run's.
func (s Scope) AdmitsHeartbeat(heartbeat []byte) bool {
	if !s.Boxed {
		return true
	}
	payload, ok := payloadOf(heartbeat)
	return ok && s.holds(payload["sessionId"]) && s.namesNoOtherTask(payload)
}

// namesNoOtherTask says whether the payload names the run's task or no task at
// all. A null names one that is not the run's.
func (s Scope) namesNoOtherTask(payload map[string]json.RawMessage) bool {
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
