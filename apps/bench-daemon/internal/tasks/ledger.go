package tasks

import (
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"slices"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
)

// Session states a chat's ledger entry is in.
const (
	sessionRunning   = "running"
	sessionResumable = "resumable"
)

// LedgerEntry is one folder the daemon made for a task: its path, for a
// worktree the clone it was added to, and the runner working in it once there
// is one. The entry of a chat also records its session: the claim it is held
// under, the Claude session to resume, whether a runner is working
// (running) or none is (resumable), and when that last changed. A disposable
// entry's folder holds nothing that is not saved elsewhere.
type LedgerEntry struct {
	TaskID    string         `json:"taskId"`
	Dir       string         `json:"dir"`
	Clone     string         `json:"clone,omitempty"`
	Runner    *RunnerProcess `json:"runner,omitempty"`
	Kind      string         `json:"kind,omitempty"`
	ClaimID   string         `json:"claimId,omitempty"`
	SessionID string         `json:"sessionId,omitempty"`
	State     string         `json:"state,omitempty"`
	UpdatedAt time.Time      `json:"updatedAt,omitzero"`
	// CostUSD is the latest cost the chat reported, cumulative across its runner
	// lives; Turns is the turns of every life so far.
	CostUSD float64 `json:"costUsd,omitempty"`
	Turns   int     `json:"turns,omitempty"`
	// Seq is the last seq sent in a task.update of the chat. Dash ignores a seq
	// no higher than the last it applied, across claims, so it only grows.
	Seq int `json:"seq,omitempty"`
	// Disposable says the folder is still being made, or its work has been
	// saved: it is removed without saving and never resumed in.
	Disposable bool `json:"disposable,omitempty"`
	// FromSaved says the folder was made from saved work of the task.
	FromSaved bool `json:"fromSaved,omitempty"`
	// Boxed says the folder is a clone of its own for a task in a container,
	// which this machine runs no git in. Repository is the task's owner/name,
	// and Start the commit the clone was made at.
	Boxed      bool   `json:"boxed,omitempty"`
	Repository string `json:"repository,omitempty"`
	Start      string `json:"start,omitempty"`
	// Network, Containers and Image are what the task's stack created, written
	// before each is made. Image is one the stack built, which outlives it.
	Network    string   `json:"network,omitempty"`
	Containers []string `json:"containers,omitempty"`
	Image      string   `json:"image,omitempty"`
	// RanImage is the ID of the image a boxed task's stack last ran in.
	RanImage string `json:"ranImage,omitempty"`
	// SaveFirst says the folder's work is saved before it is removed, though the
	// task is no chat: it was running when the daemon stopped.
	SaveFirst bool `json:"saveFirst,omitempty"`
	// Moved is where the files of a folder with no repository are moved to,
	// recorded before they are moved.
	Moved string `json:"moved,omitempty"`
	// Earlier says an earlier version of the daemon, which ran nothing in
	// containers, made the folder and no run has had it since: it may hold the
	// only copy of what that run made, so it is saved or moved aside, never
	// just deleted.
	Earlier bool `json:"earlier,omitempty"`
	// Made is where the commits the task made in the owner's clone were when its
	// folder was last saved, and nil when it made none. Of an entry marked
	// Earlier, nil says that was never looked at.
	Made *MadeCommits `json:"made,omitempty"`
	// Ended is what became of the work of a chat that was ended because it was
	// started outside a container, kept so that it can be told again.
	Ended *HostWork `json:"ended,omitempty"`
}

// savesWork says whether the folder's work is saved before it is removed.
func (e LedgerEntry) savesWork() bool {
	return (e.isChat() || e.SaveFirst || e.Earlier) && e.Clone != "" && !e.Disposable
}

// endedInDash says whether Dash has taken the result that ended the chat, whose
// entry stays only until its folder can be saved and removed.
func (e LedgerEntry) endedInDash() bool { return e.Ended != nil && e.Ended.Reported }

// hasStack says whether the entry still names a network or containers.
func (e LedgerEntry) hasStack() bool { return e.Network != "" || len(e.Containers) > 0 }

// isChat says whether the entry is a chat's, which outlives its runner.
func (e LedgerEntry) isChat() bool { return e.Kind == chatKind }

// Session is what the bench remembers of a chat between its runners: the claim
// it is held under, the Claude session to resume and whether a runner works.
type Session struct {
	ClaimID   string
	SessionID string
	State     string
	At        time.Time
	// CostUSD is the latest cost reported, cumulative across runner lives, and
	// Turns the turns of every life so far. A zero leaves what is recorded, and
	// Turns only grows.
	CostUSD float64
	Turns   int
	// Seq is the last seq sent for the chat. It only grows too.
	Seq int
}

// apply merges the session into the entry: what the session leaves out stays,
// the cost is the latest, the turns and seq only grow, and a session no
// longer running has no runner.
func (e *LedgerEntry) apply(session Session) {
	e.ClaimID = cmp.Or(session.ClaimID, e.ClaimID)
	e.SessionID = cmp.Or(session.SessionID, e.SessionID)
	e.State = cmp.Or(session.State, e.State)
	if !session.At.IsZero() {
		e.UpdatedAt = session.At.UTC()
	}
	if session.CostUSD != 0 {
		e.CostUSD = session.CostUSD
	}
	e.Turns = max(e.Turns, session.Turns)
	e.Seq = max(e.Seq, session.Seq)
	if e.State == sessionResumable {
		e.Runner = nil
	}
}

// Ledger keeps the folders made for tasks in a file, so a daemon that was
// killed can remove them when it starts again.
type Ledger struct {
	// Path is the ledger file, created with its folder on the first Add.
	Path string

	mu sync.Mutex
}

type ledgerFile struct {
	// Containers says a daemon that runs tasks in containers wrote the file.
	Containers bool          `json:"containers,omitempty"`
	Entries    []LedgerEntry `json:"entries"`
}

// Entries are the folders the ledger holds, oldest first. A missing file holds
// none.
func (l *Ledger) Entries() ([]LedgerEntry, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.read()
}

// Add records a folder, replacing any earlier entry for the task.
func (l *Ledger) Add(entry LedgerEntry) error {
	l.mu.Lock()
	defer l.mu.Unlock()

	entries, err := l.read()
	if err != nil {
		return err
	}
	entries = slices.DeleteFunc(entries, func(held LedgerEntry) bool { return held.TaskID == entry.TaskID })
	return l.write(append(entries, entry))
}

// SetRunner records the runner working in the task's folder. A task with no
// entry is not an error.
func (l *Ledger) SetRunner(taskID string, runner RunnerProcess) error {
	l.mu.Lock()
	defer l.mu.Unlock()

	entries, err := l.read()
	if err != nil {
		return err
	}
	index := slices.IndexFunc(entries, func(held LedgerEntry) bool { return held.TaskID == taskID })
	if index < 0 {
		return nil
	}
	entries[index].Runner = &runner
	return l.write(entries)
}

// SetSession records the session of a chat's entry. A session no longer
// running has no runner. A task with no entry is not an error.
func (l *Ledger) SetSession(taskID string, session Session) error {
	l.mu.Lock()
	defer l.mu.Unlock()

	entries, err := l.read()
	if err != nil {
		return err
	}
	index := slices.IndexFunc(entries, func(held LedgerEntry) bool { return held.TaskID == taskID })
	if index < 0 {
		return nil
	}
	entries[index].apply(session)
	return l.write(entries)
}

// SetDisposable records whether the task's folder may be removed without
// saving what is in it. A task with no entry is not an error.
func (l *Ledger) SetDisposable(taskID string, disposable bool) error {
	_, err := l.Change(taskID, func(entry *LedgerEntry) { entry.Disposable = disposable })
	return err
}

// Change changes the task's entry, and says whether it has one.
func (l *Ledger) Change(taskID string, change func(*LedgerEntry)) (bool, error) {
	l.mu.Lock()
	defer l.mu.Unlock()

	entries, err := l.read()
	if err != nil {
		return false, err
	}
	index := slices.IndexFunc(entries, func(held LedgerEntry) bool { return held.TaskID == taskID })
	if index < 0 {
		return false, nil
	}
	change(&entries[index])
	return true, l.write(entries)
}

// Remove drops the task's entry. A task with none is not an error.
func (l *Ledger) Remove(taskID string) error {
	l.mu.Lock()
	defer l.mu.Unlock()

	entries, err := l.read()
	if err != nil {
		return err
	}
	kept := slices.DeleteFunc(slices.Clone(entries), func(held LedgerEntry) bool { return held.TaskID == taskID })
	if len(kept) == len(entries) {
		return nil
	}
	return l.write(kept)
}

func (l *Ledger) read() ([]LedgerEntry, error) {
	content, err := os.ReadFile(l.Path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read the task ledger: %w", err)
	}

	var stored ledgerFile
	if err := json.Unmarshal(content, &stored); err != nil {
		return nil, fmt.Errorf("read the task ledger %s: %w", l.Path, err)
	}
	if !stored.Containers {
		for i := range stored.Entries {
			stored.Entries[i].Earlier = true
		}
	}
	return stored.Entries, nil
}

func (l *Ledger) write(entries []LedgerEntry) error {
	content, err := json.MarshalIndent(ledgerFile{Containers: true, Entries: entries}, "", "  ")
	if err != nil {
		return fmt.Errorf("encode the task ledger: %w", err)
	}
	if err := atomicfile.Write(l.Path, append(content, '\n'), 0o600); err != nil {
		return fmt.Errorf("write the task ledger: %w", err)
	}
	return nil
}
