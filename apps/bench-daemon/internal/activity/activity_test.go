package activity_test

import (
	"encoding/json"
	"fmt"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/activity"
)

var start = time.Date(2026, 11, 30, 12, 0, 0, 0, time.UTC)

func beat(harness, session, status string, at time.Time) json.RawMessage {
	return json.RawMessage(fmt.Sprintf(
		`{"emittedAt":%q,"payload":{"sessionId":%q,"harness":%q,"status":%q}}`,
		at.Format(time.RFC3339), session, harness, status,
	))
}

func trackerAt(now *time.Time) *activity.Tracker {
	return &activity.Tracker{Now: func() time.Time { return *now }}
}

func TestBusyWhileASessionOfTheHarnessIsWorking(t *testing.T) {
	now := start
	tracker := trackerAt(&now)

	tracker.Observe([]json.RawMessage{
		beat("claude-code", "s1", "working", start),
		beat("codex", "s2", "complete", start),
	})

	if !tracker.Busy("claude-code") {
		t.Error("Busy(claude-code) = false, want true while a session is working")
	}
	if tracker.Busy("codex") {
		t.Error("Busy(codex) = true, want false once its session completed")
	}
}

func TestSeenCoversSessionsWithinTheWindowOfTheirHarness(t *testing.T) {
	now := start
	tracker := trackerAt(&now)
	tracker.Observe([]json.RawMessage{beat("claude-code", "s1", "complete", start)})

	if !tracker.Seen("claude-code", "s1") {
		t.Error("Seen(claude-code, s1) = false, want true for a recent heartbeat whatever its status")
	}
	if tracker.Seen("codex", "s1") || tracker.Seen("claude-code", "s2") {
		t.Error("Seen() = true for a harness or session with no heartbeat, want false")
	}

	now = start.Add(activity.DefaultWindow + time.Second)
	if tracker.Seen("claude-code", "s1") {
		t.Error("Seen(claude-code, s1) = true after the window, want false")
	}
}

func TestBusyCountsAWaitingSessionButNotOneAwaitingAPerson(t *testing.T) {
	now := start
	tracker := trackerAt(&now)

	tracker.Observe([]json.RawMessage{beat("claude-code", "s1", "waiting", start)})
	waiting := tracker.Busy("claude-code")
	tracker.Observe([]json.RawMessage{beat("claude-code", "s1", "question", start.Add(time.Second))})

	if !waiting {
		t.Error("Busy() = false while a session waits on CI, want true")
	}
	if tracker.Busy("claude-code") {
		t.Error("Busy() = true while the session asks a person a question, want false")
	}
}

func TestBusyUsesTheLatestHeartbeatOfASessionWhateverOrderTheyArrive(t *testing.T) {
	now := start
	tracker := trackerAt(&now)

	tracker.Observe([]json.RawMessage{
		beat("claude-code", "s1", "complete", start.Add(time.Minute)),
		beat("claude-code", "s1", "working", start),
	})

	if tracker.Busy("claude-code") {
		t.Error("Busy() = true, want false: the older working heartbeat arrived late")
	}
}

func TestBusyForgetsASessionThatWentQuiet(t *testing.T) {
	now := start
	tracker := trackerAt(&now)
	tracker.Observe([]json.RawMessage{beat("claude-code", "s1", "working", start)})

	now = start.Add(activity.DefaultWindow + time.Second)

	if tracker.Busy("claude-code") {
		t.Error("Busy() = true after the session was silent past the window, want false")
	}
}

func TestObserveIgnoresWhatIsNotAHeartbeat(t *testing.T) {
	now := start
	tracker := trackerAt(&now)

	tracker.Observe([]json.RawMessage{
		json.RawMessage(`not json`),
		json.RawMessage(`{"payload":{"harness":"claude-code","status":"working"}}`),
		beat("claude-code", "s1", "working", start),
	})

	if !tracker.Busy("claude-code") {
		t.Error("Busy() = false, want true: the valid heartbeat in the batch counts")
	}
}
