// Package activity follows what the agents on this bench are doing, from the
// heartbeats the daemon forwards to Dash, so it can tell whether an agent
// using a harness is at work before it updates that harness.
package activity

import (
	"encoding/json"
	"sync"
	"time"
)

// DefaultWindow is how long a session that has said nothing still counts as
// working. Harness hooks send a heartbeat at every step, so a session quiet for
// longer has stopped without saying so.
const DefaultWindow = 10 * time.Minute

type session struct {
	harness string
	busy    bool
	at      time.Time
}

type heartbeat struct {
	EmittedAt time.Time `json:"emittedAt"`
	Payload   struct {
		SessionID string `json:"sessionId"`
		Harness   string `json:"harness"`
		Status    string `json:"status"`
	} `json:"payload"`
}

// Tracker remembers the latest state of each agent session it has seen a
// heartbeat for. It is safe for concurrent use.
type Tracker struct {
	// Window is how long a silent session still counts as working. Zero means
	// DefaultWindow.
	Window time.Duration

	// Now is the current time. A nil Now means time.Now.
	Now func() time.Time

	mu       sync.Mutex
	sessions map[string]session
}

// Observe takes in a batch of heartbeats as the hooks wrote them. Anything
// that is not a heartbeat with a session, a harness and a time is ignored, so
// a malformed line never stops the batch.
func (t *Tracker) Observe(batch []json.RawMessage) {
	t.mu.Lock()
	defer t.mu.Unlock()

	if t.sessions == nil {
		t.sessions = map[string]session{}
	}
	for _, raw := range batch {
		var beat heartbeat
		if err := json.Unmarshal(raw, &beat); err != nil {
			continue
		}
		payload := beat.Payload
		if payload.SessionID == "" || payload.Harness == "" || beat.EmittedAt.IsZero() {
			continue
		}

		key := payload.Harness + "\x00" + payload.SessionID
		if known, ok := t.sessions[key]; ok && known.at.After(beat.EmittedAt) {
			continue
		}
		t.sessions[key] = session{
			harness: payload.Harness,
			busy:    payload.Status == "working" || payload.Status == "waiting",
			at:      beat.EmittedAt,
		}
	}
	t.forgetStale()
}

// Busy says whether an agent session using the harness is working: its latest
// heartbeat says it is working or waiting on something outside itself, and
// that heartbeat is within the window.
func (t *Tracker) Busy(harnessID string) bool {
	t.mu.Lock()
	defer t.mu.Unlock()

	t.forgetStale()
	for _, known := range t.sessions {
		if known.harness == harnessID && known.busy {
			return true
		}
	}
	return false
}

// Seen reports whether a heartbeat of the session, in the given harness, is
// within the window, so a session that has ended or gone quiet is not counted.
func (t *Tracker) Seen(harnessID, sessionID string) bool {
	t.mu.Lock()
	defer t.mu.Unlock()

	t.forgetStale()
	_, ok := t.sessions[harnessID+"\x00"+sessionID]
	return ok
}

func (t *Tracker) forgetStale() {
	cutoff := t.now().Add(-t.window())
	for key, known := range t.sessions {
		if known.at.Before(cutoff) {
			delete(t.sessions, key)
		}
	}
}

func (t *Tracker) now() time.Time {
	if t.Now == nil {
		return time.Now()
	}
	return t.Now()
}

func (t *Tracker) window() time.Duration {
	if t.Window == 0 {
		return DefaultWindow
	}
	return t.Window
}
