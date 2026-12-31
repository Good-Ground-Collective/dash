package sandbox

import (
	"crypto/rand"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// testFolderPrefix starts the name of a folder FolderIn makes. Its dot keeps
// it from being taken for a task's or a run's.
const testFolderPrefix = ".mount-test-"

// SharedFolder is one of the places tasks mount folders from.
type SharedFolder struct {
	// MakeTestFolder makes a new, empty folder for one test, where and as a
	// run's mounted folder is made. It answers the folder and what removes it
	// with everything in it.
	MakeTestFolder func() (dir string, remove func(), err error)
	// ReadOnly says tasks only read what they mount from this place.
	ReadOnly bool
}

// FolderIn is the MakeTestFolder of a place whose folders are made with mode,
// as limited by the umask. It makes dir with that mode when it is missing, and
// first removes the folders that killed tests left there: only one test runs at
// a time, so any it finds is one of those.
func FolderIn(dir string, mode fs.FileMode) func() (string, func(), error) {
	return func() (string, func(), error) {
		if !filepath.IsAbs(dir) {
			return "", nil, fmt.Errorf("%q is not an absolute folder", dir)
		}
		if err := os.MkdirAll(dir, mode); err != nil {
			return "", nil, err
		}
		removeAbandoned(dir)
		made := filepath.Join(dir, testFolderPrefix+rand.Text())
		if err := os.Mkdir(made, mode); err != nil {
			return "", nil, err
		}
		return made, func() { _ = os.RemoveAll(made) }, nil
	}
}

func removeAbandoned(dir string) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	for _, entry := range entries {
		if entry.IsDir() && strings.HasPrefix(entry.Name(), testFolderPrefix) {
			_ = os.RemoveAll(filepath.Join(dir, entry.Name()))
		}
	}
}
