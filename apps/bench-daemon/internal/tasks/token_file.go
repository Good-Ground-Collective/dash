package tasks

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
)

const (
	// taskStateFolder holds one state folder per task under the mailbox root. No
	// session's folder can take its name, since a session stem has no dot.
	taskStateFolder = ".tasks"
	tokenFileName   = "github-token"
	tokenFileMode   = 0o600
)

var errNoTaskStateFolder = errors.New("no folder for the task's state")

// tokenFile is the file in a task's state folder that holds the GitHub token of
// its run, and nothing else.
type tokenFile struct {
	dir string
}

func newTokenFile(stateDir, taskID string) (tokenFile, error) {
	if !filepath.IsAbs(stateDir) || !taskFolderName.MatchString(taskID) {
		return tokenFile{}, fmt.Errorf("%w: task %q under %q", errNoTaskStateFolder, taskID, stateDir)
	}
	return tokenFile{dir: filepath.Join(stateDir, taskStateFolder, taskID)}, nil
}

// Path is where the token is read from.
func (f tokenFile) Path() string { return filepath.Join(f.dir, tokenFileName) }

// Write replaces the token, so that a reader finds either the old one or the new
// one, readable by the bench's account alone.
func (f tokenFile) Write(token string) error {
	if err := os.MkdirAll(f.dir, 0o700); err != nil {
		return fmt.Errorf("make the folder of the token file: %w", err)
	}
	return atomicfile.Write(f.Path(), []byte(token), tokenFileMode)
}

// Remove deletes the task's state folder, with the token and anything a write
// cut short left beside it.
func (f tokenFile) Remove() error {
	if err := os.RemoveAll(f.dir); err != nil {
		return fmt.Errorf("remove the token file: %w", err)
	}
	return nil
}

// removeTokenFiles deletes every task's token under stateDir. A stateDir that is
// not absolute names no folder of the bench, so nothing is deleted.
func removeTokenFiles(stateDir string) error {
	if !filepath.IsAbs(stateDir) {
		return nil
	}
	if err := os.RemoveAll(filepath.Join(stateDir, taskStateFolder)); err != nil {
		return fmt.Errorf("remove the token files: %w", err)
	}
	return nil
}
