package runstate

import (
	"path/filepath"
	"slices"
	"time"
)

// State is one task run's own state folders.
type State struct {
	TaskID string `json:"taskId"`

	// Dir is the run's folder, which holds both roots.
	Dir string `json:"dir"`

	// Sessions are the sessions whose mailbox items this run takes.
	Sessions []string `json:"sessions,omitempty"`

	// EndedAt is when the task ended. Zero while the run, or the chat it can
	// resume, goes on.
	EndedAt time.Time `json:"endedAt,omitzero"`
}

// MailboxRoot is the run's AGENTIC_STATE_DIR.
func (s State) MailboxRoot() string { return filepath.Join(s.Dir, "state", "agentic") }

// HooksRoot is the run's DASH_STATE_DIR.
func (s State) HooksRoot() string { return filepath.Join(s.Dir, "state", "dash") }

// Ended says whether the task of this run has ended, so the folders go once
// nothing in them is waiting.
func (s State) Ended() bool { return !s.EndedAt.IsZero() }

// Holds says whether the run takes the session's items.
func (s State) Holds(sessionID string) bool { return slices.Contains(s.Sessions, sessionID) }
