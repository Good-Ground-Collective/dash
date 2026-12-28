package runstate

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// boxedMarker is the file in a run's folder, beside the folders the run can
// write, that says the run is boxed.
const boxedMarker = "boxed"

func (s *Store) writeBoxedMarker(taskID string) error {
	if err := os.MkdirAll(s.Dir, folderMode); err != nil {
		return err
	}
	runs, err := os.OpenRoot(s.Dir)
	if err != nil {
		return err
	}
	defer func() { _ = runs.Close() }()

	if err := makeFolder(runs, taskID); err != nil {
		return err
	}
	run, err := files.OpenFolder(runs, taskID)
	if err != nil {
		return err
	}
	defer func() { _ = run.Close() }()
	return run.WriteFile(boxedMarker, nil, 0o600)
}

// hasBoxedMarker is false only when the run's folder certainly has no marker.
func hasBoxedMarker(run State) bool {
	_, err := os.Lstat(filepath.Join(run.Dir, boxedMarker))
	return !errors.Is(err, fs.ErrNotExist)
}

// belongsElsewhere says whether the session, or one whose files go by the same
// name, is another run's, was one's, or is a session on the bench itself.
func (s *Store) belongsElsewhere(held ledger, taskID, sessionID string) bool {
	stem := standards.SessionStem(sessionID)
	same := func(other string) bool { return other == sessionID || standards.SessionStem(other) == stem }
	if slices.ContainsFunc(held.Runs, func(run State) bool { return run.TaskID != taskID && slices.ContainsFunc(run.Sessions, same) }) {
		return true
	}
	if slices.ContainsFunc(held.EndedSessions, func(gone forgottenSession) bool { return same(gone.ID) }) {
		return true
	}
	return slices.ContainsFunc(s.Shared, func(root string) bool { return root != "" && hasSessionFiles(root, stem) })
}

// hasSessionFiles says whether the bench-wide root may hold files of the session
// whose files go by stem.
func hasSessionFiles(root, stem string) bool {
	return slices.ContainsFunc([]string{
		filepath.Join(root, stem),
		filepath.Join(root, "outbox", stem+".jsonl"),
		filepath.Join(root, "sessions", stem+".json"),
	}, func(path string) bool {
		_, err := os.Lstat(path)
		return !errors.Is(err, fs.ErrNotExist)
	})
}
