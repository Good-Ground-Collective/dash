package tasks

import (
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
)

const (
	// taskStateFolder holds one state folder per run under the mailbox root. No
	// session's folder can take its name, since a session stem has no dot.
	taskStateFolder = ".tasks"
	tokenFileName   = "github-token"
	tokenFileMode   = 0o600
	runFolderMode   = 0o700
	// taskStateMode lets the bench's account enter the state folder and change
	// what it holds but not list it, so one run cannot find another's folder.
	taskStateMode = 0o300
	// runNameBytes is how much randomness keeps a run's folder name from being
	// guessed.
	runNameBytes = 16
)

var (
	errNoTaskStateFolder = errors.New("no folder for the task's state")
	errNotAFolder        = errors.New("something other than a folder is in its place")
)

// tokenFile is the file in a run's state folder that holds the GitHub token of
// the run, and nothing else. Its errors never name the folder, since only the
// run's runner is told where it is.
type tokenFile struct {
	dir string
}

// newTokenFile names a token file for one run of the task, in a folder whose
// name is drawn from random and so differs from that of every other run.
func newTokenFile(stateDir, taskID string, random io.Reader) (tokenFile, error) {
	if !filepath.IsAbs(stateDir) || !taskFolderName.MatchString(taskID) {
		return tokenFile{}, fmt.Errorf("%w: task %q under %q", errNoTaskStateFolder, taskID, stateDir)
	}
	suffix := make([]byte, runNameBytes)
	if _, err := io.ReadFull(random, suffix); err != nil {
		return tokenFile{}, fmt.Errorf("name the folder of the token file: %w", err)
	}
	return tokenFile{dir: filepath.Join(stateDir, taskStateFolder, taskID+"-"+hex.EncodeToString(suffix))}, nil
}

// Path is where the token is read from.
func (f tokenFile) Path() string { return filepath.Join(f.dir, tokenFileName) }

// Write replaces the token, so that a reader finds either the old one or the new
// one, readable by the bench's account alone.
func (f tokenFile) Write(token string) error {
	if err := f.makeFolder(); err != nil {
		return fmt.Errorf("make the folder of the token file: %w", withoutPath(err))
	}
	if err := atomicfile.Write(f.Path(), []byte(token), tokenFileMode); err != nil {
		return fmt.Errorf("write the token file: %w", withoutPath(err))
	}
	return nil
}

// makeFolder makes the run's folder. The state folder above it is made
// unlistable before the run's folder appears in it, including one found with
// another mode. The modes are set outright, so the umask has no say in them. A
// link put where either folder belongs is refused, so no token is written
// through it.
func (f tokenFile) makeFolder() error {
	state := filepath.Dir(f.dir)
	if err := os.MkdirAll(filepath.Dir(state), runFolderMode); err != nil {
		return err
	}

	if err := os.Mkdir(state, taskStateMode); err != nil && !errors.Is(err, fs.ErrExist) {
		return err
	}
	if err := chmodFolder(state, taskStateMode); err != nil {
		return err
	}

	if err := os.Mkdir(f.dir, runFolderMode); err != nil && !errors.Is(err, fs.ErrExist) {
		return err
	}
	return chmodFolder(f.dir, runFolderMode)
}

// Remove deletes the run's folder, with the token and anything a write cut short
// left beside it. A folder already gone is not an error.
func (f tokenFile) Remove() error {
	if err := f.removeFolder(); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("remove the token file: %w", withoutPath(err))
	}
	return nil
}

// removeFolder empties the run's folder and then removes it by name, which needs
// no listing of the state folder. os.RemoveAll on the run's folder would open the
// state folder for reading, and the state folder stays unlistable because other
// runs may be live. A run knows where its folder is and may put a link there,
// so anything but a real folder is removed itself and never looked into.
func (f tokenFile) removeFolder() error {
	if err := chmodFolder(filepath.Dir(f.dir), taskStateMode); err != nil {
		return err
	}

	info, err := os.Lstat(f.dir)
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return os.Remove(f.dir)
	}
	restoreOwnerAccess(f.dir)

	entries, err := os.ReadDir(f.dir)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if err := os.RemoveAll(filepath.Join(f.dir, entry.Name())); err != nil {
			return err
		}
	}
	return os.Remove(f.dir)
}

// removeTokenFiles deletes every run's token under stateDir, so it is only for
// when no run is live. A stateDir that is not absolute names no folder of the
// bench, so nothing is deleted.
func removeTokenFiles(stateDir string) error {
	if !filepath.IsAbs(stateDir) {
		return nil
	}
	folder := filepath.Join(stateDir, taskStateFolder)
	restoreOwnerAccess(folder)
	if err := os.RemoveAll(folder); err != nil {
		return fmt.Errorf("remove the token files: %w", withoutPath(err))
	}
	return nil
}

// restoreOwnerAccess lets the bench's account list and change every folder from
// root down, without following links. It does what it can: a folder it cannot
// restore makes the removal that follows fail, and that reports why.
func restoreOwnerAccess(root string) {
	_ = filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err == nil && entry.IsDir() {
			_ = os.Chmod(path, runFolderMode)
		}
		return nil
	})
}

// chmodFolder sets the mode of the folder at path. os.Chmod follows links, so
// anything but a real folder is refused and what it points to is left alone.
func chmodFolder(path string, mode fs.FileMode) error {
	info, err := os.Lstat(path)
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return errNotAFolder
	}
	return os.Chmod(path, mode)
}

// withoutPath answers the cause of a file system error, leaving out the path it
// names.
func withoutPath(err error) error {
	if path, ok := errors.AsType[*fs.PathError](err); ok {
		return path.Err
	}
	if link, ok := errors.AsType[*os.LinkError](err); ok {
		return link.Err
	}
	return err
}
