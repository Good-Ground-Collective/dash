package runnerbundle

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

const runnerFileMode os.FileMode = 0o600

func (s *Source) ensureUnpacked() error {
	if s.unpackedMatches() {
		return nil
	}
	if err := atomicfile.Write(s.script, s.bundle, runnerFileMode); err != nil {
		return fmt.Errorf("unpack runner: %w", err)
	}
	if !s.unpackedMatches() {
		return fmt.Errorf("%w: %s", ErrRunnerChanged, s.script)
	}
	return nil
}

func (s *Source) unpackedMatches() bool {
	content, err := os.ReadFile(s.script)
	if err != nil {
		return false
	}
	return sha256.Sum256(content) == s.sum
}

// removeOtherRunners deletes the folders of runners unpacked by other bundles,
// and keeps going past a folder it cannot remove, answering every failure
// joined. The caller discards the answer on purpose: an old folder left behind
// only wastes disk, and must not turn tasks off.
func removeOtherRunners(runnerDir, keep string) error {
	entries, err := os.ReadDir(runnerDir)
	if err != nil {
		return fmt.Errorf("list unpacked runners in %s: %w", runnerDir, err)
	}
	var failures []error
	for _, entry := range entries {
		if entry.Name() == keep {
			continue
		}
		if err := os.RemoveAll(filepath.Join(runnerDir, entry.Name())); err != nil {
			failures = append(failures, fmt.Errorf("remove old unpacked runner %s: %w", entry.Name(), err))
		}
	}
	return errors.Join(failures...)
}

// folderMode is what atomicfile.Write makes the unpacked runner's folders with,
// as limited by the umask.
const folderMode fs.FileMode = 0o755

// SharedFolder is the unpacked runner as a place a task's container is given a
// folder from, to read.
func SharedFolder(stateDir string) sandbox.SharedFolder {
	return sandbox.SharedFolder{MakeTestFolder: sandbox.FolderIn(unpackedDir(stateDir), folderMode), ReadOnly: true}
}
