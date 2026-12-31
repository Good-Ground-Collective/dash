package tasks

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

const (
	// taskStateFolder holds one state folder per run under the mailbox root. No
	// session's folder can take its name, since a session stem has no dot.
	taskStateFolder = ".tasks"
	tokenFileName   = "github-token"
	ghConfigName    = "gh"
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

// SharedFolders are the places of the bench that a boxed task's runner is
// given folders from: the tasks' clones, the runs' state folders, the unpacked
// runner, the runs' token folders, which are made under tokenRoot as a run's
// is, and the missions' settings under the hooks' state folder.
func SharedFolders(tasksDir, runsDir string, runner sandbox.SharedFolder, tokenRoot, hooksRoot string) []sandbox.SharedFolder {
	return []sandbox.SharedFolder{
		{MakeTestFolder: sandbox.FolderIn(tasksDir, 0o700)},
		{MakeTestFolder: sandbox.FolderIn(runsDir, 0o700)},
		runner,
		{MakeTestFolder: testRunFolder(tokenRoot), ReadOnly: true},
		{MakeTestFolder: sandbox.FolderIn(filepath.Join(hooksRoot, missionConfigFolder), 0o700), ReadOnly: true},
	}
}

// testRunFolder makes, for a test of what a container can mount, a run's folder
// that is no run's and holds no token.
func testRunFolder(stateDir string) func() (string, func(), error) {
	return func() (string, func(), error) {
		folder, err := newRunFolder(stateDir, "mount-test", rand.Reader)
		if err != nil {
			return "", nil, err
		}
		remove := func() { _ = folder.Remove() }
		if err := folder.Make(); err != nil {
			remove()
			return "", nil, err
		}
		return folder.dir, remove, nil
	}
}

// runFolder is the folder of one run in the task state folder. It holds the
// run's gh config folder and, for a run with GitHub, the file of its token. Its
// errors never name the folder, since only the run's runner is told where it is.
type runFolder struct {
	dir string
}

// newRunFolder names a folder for one run of the task, drawn from random and so
// different from that of every other run.
func newRunFolder(stateDir, taskID string, random io.Reader) (runFolder, error) {
	if !filepath.IsAbs(stateDir) || !taskFolderName.MatchString(taskID) {
		return runFolder{}, fmt.Errorf("%w: task %q under %q", errNoTaskStateFolder, taskID, stateDir)
	}
	suffix := make([]byte, runNameBytes)
	if _, err := io.ReadFull(random, suffix); err != nil {
		return runFolder{}, fmt.Errorf("name the run's folder: %w", err)
	}
	return runFolder{dir: filepath.Join(stateDir, taskStateFolder, taskID+"-"+hex.EncodeToString(suffix))}, nil
}

// TokenPath is where the run's GitHub token is read from.
func (f runFolder) TokenPath() string { return filepath.Join(f.dir, tokenFileName) }

// GHConfigDir is where the run's gh keeps its config.
func (f runFolder) GHConfigDir() string { return filepath.Join(f.dir, ghConfigName) }

// Make makes the folder with an empty gh config folder in it, both for the
// bench's account alone.
func (f runFolder) Make() error {
	if err := f.makeFolder(); err != nil {
		return fmt.Errorf("make the run's folder: %w", withoutPath(err))
	}
	if err := os.Mkdir(f.GHConfigDir(), runFolderMode); err != nil {
		return fmt.Errorf("make the run's gh config folder: %w", withoutPath(err))
	}
	if err := chmodFolder(f.GHConfigDir(), runFolderMode); err != nil {
		return fmt.Errorf("make the run's gh config folder: %w", withoutPath(err))
	}
	return nil
}

// WriteToken replaces the token, so that a reader finds either the old one or
// the new one, readable by the bench's account alone.
func (f runFolder) WriteToken(token string) error {
	if err := f.makeFolder(); err != nil {
		return fmt.Errorf("make the folder of the token file: %w", withoutPath(err))
	}
	if err := atomicfile.Write(f.TokenPath(), []byte(token), tokenFileMode); err != nil {
		return fmt.Errorf("write the token file: %w", withoutPath(err))
	}
	return nil
}

// RemoveToken deletes the token file and leaves the folder. A file already gone
// is not an error.
func (f runFolder) RemoveToken() error {
	if err := os.Remove(f.TokenPath()); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("remove the token file: %w", withoutPath(err))
	}
	return nil
}

// makeFolder makes the run's folder. The state folder above it is made
// unlistable before the run's folder appears in it, including one found with
// another mode. The modes are set outright, so the umask has no say in them. A
// link put where either folder belongs is refused, so no token is written
// through it.
func (f runFolder) makeFolder() error {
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

// Remove deletes the run's folder and everything in it. A folder already gone is
// not an error.
func (f runFolder) Remove() error {
	if err := f.removeFolder(); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("remove the run's folder: %w", withoutPath(err))
	}
	return nil
}

// removeFolder empties the run's folder and then removes it by name, which needs
// no listing of the state folder. os.RemoveAll on the run's folder would open the
// state folder for reading, and the state folder stays unlistable because other
// runs may be live. A run knows where its folder is and may put a link there,
// so anything but a real folder is removed itself and never looked into.
func (f runFolder) removeFolder() error {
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

// removeRunFolders deletes every run's folder under stateDir, so it is only for
// when no run is live. A stateDir that is not absolute names no folder of the
// bench, so nothing is deleted.
func removeRunFolders(stateDir string) error {
	if !filepath.IsAbs(stateDir) {
		return nil
	}
	folder := filepath.Join(stateDir, taskStateFolder)
	restoreOwnerAccess(folder)
	if err := os.RemoveAll(folder); err != nil {
		return fmt.Errorf("remove the run folders: %w", withoutPath(err))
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
