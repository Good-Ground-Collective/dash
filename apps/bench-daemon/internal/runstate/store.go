// Package runstate keeps the state folders each task run has of its own: a
// mailbox root and a hooks state root that no other session on the bench
// shares. A run can write anything in them.
package runstate

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sync"
	"syscall"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
)

const (
	ledgerName   = "ledger.json"
	folderMode   = 0o700
	forgetAfter  = 30 * 24 * time.Hour
	maxForgotten = 1000

	// markerUnit is the service file the run's marker names. It has to exist
	// wherever the run's hooks look, inside a container too, or they would
	// start a relay of their own.
	markerUnit = "/"
)

var taskFolderName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]*$`)

var (
	// ErrTaskName means a task id cannot name a folder.
	ErrTaskName = errors.New("the task id cannot name a folder")

	// ErrSharedRoot means the runs' folders would be inside a bench-wide root.
	ErrSharedRoot = errors.New("the folders of task runs would be inside a bench-wide state folder")

	// ErrRunGoesOn means the folders of a run that has not ended were to be removed.
	ErrRunGoesOn = errors.New("the task run has not ended")
)

// Store is the state folders of the bench's task runs, under Dir, with a ledger
// of its own that is written before a folder is made. It is safe for
// concurrent use.
type Store struct {
	// Dir holds one folder per task run, and the ledger.
	Dir string

	// Shared are the bench-wide state roots, which Dir must not be inside.
	Shared []string

	// Now is the current time. A nil Now means time.Now.
	Now func() time.Time

	mu      sync.Mutex
	adopted bool
	once    sync.Once
	changed chan struct{}
}

type ledger struct {
	Runs          []State            `json:"runs"`
	EndedSessions []forgottenSession `json:"endedSessions,omitempty"`
}

// forgottenSession is a session whose run's folders were removed.
type forgottenSession struct {
	ID string    `json:"id"`
	At time.Time `json:"at"`
}

// Changed receives a value after the set of runs, or whether one has ended,
// changes. It is for one receiver.
func (s *Store) Changed() <-chan struct{} { return s.signal() }

func (s *Store) signal() chan struct{} {
	s.once.Do(func() { s.changed = make(chan struct{}, 1) })
	return s.changed
}

func (s *Store) notify() {
	select {
	case s.signal() <- struct{}{}:
	default:
	}
}

// Open makes the folders of the task's run, or answers the ones it has, and
// marks its hooks state as served by the bench daemon. A task that had ended
// goes on again.
func (s *Store) Open(taskID string) (State, error) {
	if !taskFolderName.MatchString(taskID) {
		return State{}, fmt.Errorf("%w: %q", ErrTaskName, taskID)
	}
	if err := s.checkApart(); err != nil {
		return State{}, err
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	held, err := s.load()
	if err != nil {
		return State{}, err
	}

	state := State{TaskID: taskID, Dir: filepath.Join(s.Dir, taskID)}
	if index := indexOf(held.Runs, taskID); index >= 0 {
		held.Runs[index].EndedAt = time.Time{}
		state = held.Runs[index]
	} else {
		held.Runs = append(held.Runs, state)
	}
	if err := s.save(held); err != nil {
		return State{}, err
	}
	if err := s.makeFolders(state); err != nil {
		return State{}, fmt.Errorf("make the state folders of task %s: %w", taskID, err)
	}
	s.notify()
	return state, nil
}

func (s *Store) makeFolders(state State) error {
	runs, err := os.OpenRoot(s.Dir)
	if err != nil {
		return err
	}
	defer func() { _ = runs.Close() }()

	if err := makeFolder(runs, state.TaskID); err != nil {
		return err
	}
	run, err := files.OpenFolder(runs, state.TaskID)
	if err != nil {
		return err
	}
	defer func() { _ = run.Close() }()
	for _, folder := range []string{"state", filepath.Join("state", "agentic"), filepath.Join("state", "dash")} {
		if err := makeFolder(run, folder); err != nil {
			return err
		}
	}

	confined, err := files.OpenConfined(state.Dir)
	if err != nil {
		return err
	}
	defer func() { _ = confined.Close() }()
	return heartbeats.Dir{Root: state.HooksRoot(), Files: confined}.MarkServiceInstalled(markerUnit)
}

// makeFolder makes the folder under root for the bench's account alone, replacing
// whatever else a run left in its place.
func makeFolder(root *os.Root, folder string) error {
	info, err := root.Lstat(folder)
	if err == nil && !info.IsDir() {
		err = root.Remove(folder)
		if err == nil {
			err = fs.ErrNotExist
		}
	}
	if errors.Is(err, fs.ErrNotExist) {
		err = root.Mkdir(folder, folderMode)
	}
	if err != nil {
		return err
	}
	return root.Chmod(folder, folderMode)
}

func (s *Store) checkApart() error {
	dir := resolved(s.Dir)
	for _, shared := range s.Shared {
		if shared == "" {
			continue
		}
		relative, err := filepath.Rel(resolved(shared), dir)
		if err == nil && filepath.IsLocal(relative) {
			return ErrSharedRoot
		}
	}
	return nil
}

// resolved follows the links in the part of path that exists.
func resolved(path string) string {
	if target, err := filepath.EvalSymlinks(path); err == nil {
		return target
	}
	parent := filepath.Dir(path)
	if parent == path {
		return path
	}
	return filepath.Join(resolved(parent), filepath.Base(path))
}

// Bind records that the session's items are for the task's run. The first run
// that goes on and holds a session keeps it.
func (s *Store) Bind(taskID, sessionID string) error {
	return s.change(func(held *ledger) bool {
		index := indexOf(held.Runs, taskID)
		taken := slices.ContainsFunc(held.Runs, func(run State) bool { return !run.Ended() && run.Holds(sessionID) })
		if index < 0 || taken || sessionID == "" {
			return false
		}
		held.Runs[index].Sessions = append(held.Runs[index].Sessions, sessionID)
		held.EndedSessions = slices.DeleteFunc(held.EndedSessions, func(gone forgottenSession) bool { return gone.ID == sessionID })
		return true
	})
}

// End marks the task's run as ended. A task with no run is not an error.
func (s *Store) End(taskID string) error {
	return s.change(func(held *ledger) bool {
		index := indexOf(held.Runs, taskID)
		if index < 0 || held.Runs[index].Ended() {
			return false
		}
		held.Runs[index].EndedAt = s.now().UTC()
		return true
	})
}

func (s *Store) change(apply func(held *ledger) (changed bool)) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	held, err := s.load()
	if err != nil {
		return err
	}
	if !apply(&held) {
		return nil
	}
	if err := s.save(held); err != nil {
		return err
	}
	s.notify()
	return nil
}

// States are the runs that have folders.
func (s *Store) States() ([]State, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	held, err := s.load()
	return held.Runs, err
}

// State is the task's run, and false when it has none.
func (s *Store) State(taskID string) (State, bool, error) {
	states, err := s.States()
	if index := indexOf(states, taskID); index >= 0 {
		return states[index], true, err
	}
	return State{}, false, err
}

// Holder is the run that takes the session's items, one that goes on before
// one that has ended, and false when no run does.
func (s *Store) Holder(sessionID string) (State, bool, error) {
	states, err := s.States()
	var found State
	held := false
	for _, state := range states {
		if state.Holds(sessionID) && (!held || found.Ended()) {
			found, held = state, true
		}
	}
	return found, held, err
}

// SessionEnded says whether the session belonged to a run that has ended.
func (s *Store) SessionEnded(sessionID string) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	held, err := s.load()
	if err != nil {
		return false, err
	}
	holds := func(run State) bool { return run.Holds(sessionID) }
	if slices.ContainsFunc(held.Runs, func(run State) bool { return !run.Ended() && holds(run) }) {
		return false, nil
	}
	removed := slices.ContainsFunc(held.EndedSessions, func(gone forgottenSession) bool { return gone.ID == sessionID })
	return removed || slices.ContainsFunc(held.Runs, holds), nil
}

// Remove deletes the folders of a run that has ended, and then its entry. A
// task with no run is not an error.
func (s *Store) Remove(taskID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	held, err := s.load()
	if err != nil {
		return err
	}
	index := indexOf(held.Runs, taskID)
	if index < 0 {
		return nil
	}
	state := held.Runs[index]
	if !state.Ended() {
		return ErrRunGoesOn
	}
	if err := s.removeFolder(state.TaskID); err != nil {
		return fmt.Errorf("remove the state folders of task %s: %w", taskID, err)
	}

	for _, session := range state.Sessions {
		held.EndedSessions = append(held.EndedSessions, forgottenSession{ID: session, At: s.now().UTC()})
	}
	held.Runs = slices.Delete(held.Runs, index, index+1)
	if err := s.save(held); err != nil {
		return err
	}
	s.notify()
	return nil
}

// removeFolder deletes the run's folder, or the link a run put in its place,
// without following any link out of the run's own folder.
func (s *Store) removeFolder(taskID string) error {
	runs, err := os.OpenRoot(s.Dir)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	defer func() { _ = runs.Close() }()

	if info, err := runs.Lstat(taskID); err == nil && info.IsDir() {
		_ = runs.Chmod(taskID, folderMode)
	}
	if run, err := files.OpenFolder(runs, taskID); err == nil {
		restoreOwnerAccess(run, ".")
		_ = run.Close()
	}
	return runs.RemoveAll(taskID)
}

// restoreOwnerAccess makes the folders under folder ones their owner can empty,
// whatever modes a run gave them. Links are left alone.
func restoreOwnerAccess(run *os.Root, folder string) {
	info, err := run.Lstat(folder)
	if err != nil || !info.IsDir() || run.Chmod(folder, folderMode) != nil {
		return
	}
	opened, err := run.OpenFile(folder, os.O_RDONLY|syscall.O_NONBLOCK, 0)
	if err != nil {
		return
	}
	entries, _ := opened.ReadDir(-1)
	_ = opened.Close()
	for _, entry := range entries {
		if entry.IsDir() {
			restoreOwnerAccess(run, filepath.Join(folder, entry.Name()))
		}
	}
}

// load reads the ledger. The first load also takes in the folders the ledger
// does not name, so none is left behind, and deletes nothing.
func (s *Store) load() (ledger, error) {
	path := filepath.Join(s.Dir, ledgerName)
	held, err := readLedger(path)
	var damaged *json.SyntaxError
	var mistyped *json.UnmarshalTypeError
	if errors.As(err, &damaged) || errors.As(err, &mistyped) {
		if renameErr := os.Rename(path, path+".bad"); renameErr != nil {
			return ledger{}, errors.Join(err, renameErr)
		}
		s.adopted, held, err = false, ledger{}, nil
	}
	if err != nil {
		return ledger{}, fmt.Errorf("read the ledger of task runs: %w", err)
	}
	if s.adopted {
		return held, nil
	}

	entries, err := os.ReadDir(s.Dir)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return ledger{}, fmt.Errorf("list the folders of task runs: %w", err)
	}
	found := false
	for _, entry := range entries {
		if !entry.IsDir() || !taskFolderName.MatchString(entry.Name()) || indexOf(held.Runs, entry.Name()) >= 0 {
			continue
		}
		held.Runs = append(held.Runs, State{TaskID: entry.Name(), Dir: filepath.Join(s.Dir, entry.Name())})
		found = true
	}
	if found {
		if err := s.save(held); err != nil {
			return ledger{}, err
		}
	}
	s.adopted = true
	return held, nil
}

// readLedger reads the ledger at path. A missing file holds nothing. An entry
// that names no folder of the runs' own is dropped.
func readLedger(path string) (ledger, error) {
	content, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return ledger{}, nil
	}
	if err != nil {
		return ledger{}, err
	}
	var held ledger
	if err := json.Unmarshal(content, &held); err != nil {
		return ledger{}, err
	}
	held.Runs = slices.DeleteFunc(held.Runs, func(run State) bool {
		return !taskFolderName.MatchString(run.TaskID) || run.Dir != filepath.Join(filepath.Dir(path), run.TaskID)
	})
	return held, nil
}

func (s *Store) save(held ledger) error {
	oldest := s.now().Add(-forgetAfter)
	held.EndedSessions = slices.DeleteFunc(held.EndedSessions, func(gone forgottenSession) bool { return gone.At.Before(oldest) })
	held.EndedSessions = held.EndedSessions[max(len(held.EndedSessions)-maxForgotten, 0):]

	content, err := json.MarshalIndent(held, "", "  ")
	if err != nil {
		return fmt.Errorf("encode the ledger of task runs: %w", err)
	}
	if err := os.MkdirAll(s.Dir, folderMode); err != nil {
		return fmt.Errorf("make the folder of task runs: %w", err)
	}
	if err := atomicfile.Write(filepath.Join(s.Dir, ledgerName), append(content, '\n'), 0o600); err != nil {
		return fmt.Errorf("write the ledger of task runs: %w", err)
	}
	return nil
}

func (s *Store) now() time.Time {
	if s.Now == nil {
		return time.Now()
	}
	return s.Now()
}

func indexOf(runs []State, taskID string) int {
	return slices.IndexFunc(runs, func(run State) bool { return run.TaskID == taskID })
}
