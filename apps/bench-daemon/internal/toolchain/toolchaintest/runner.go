// Package toolchaintest has a fake of the programs the toolchain looks for, so
// tests of the toolchain and of the commands that use it never run a real
// node, claude or git.
package toolchaintest

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

// ErrNotFound is what Runner answers for a program it was not given.
var ErrNotFound = errors.New("no such tool")

// Runner locates and runs programs from tables. Versions are keyed by the
// program's file name, so a tool answers the same wherever it is found.
type Runner struct {
	// Paths maps a program name to the path Locate answers.
	Paths map[string]string

	// Versions maps a program's file name to what Run prints for it.
	Versions map[string]string
}

// Locate answers the path given for program, or ErrNotFound.
func (r Runner) Locate(program string) (string, error) {
	if path, ok := r.Paths[program]; ok {
		return path, nil
	}
	return "", ErrNotFound
}

// Run answers the version printed for the file name of program, or ErrNotFound.
func (r Runner) Run(_ context.Context, program string, _ ...string) (string, error) {
	if printed, ok := r.Versions[filepath.Base(program)]; ok {
		return printed, nil
	}
	return "", ErrNotFound
}

// Installed writes an empty executable file in a new temporary directory for
// each program in versions, and answers a Runner that finds them there and
// prints the given version for each.
func Installed(t *testing.T, versions map[string]string) Runner {
	t.Helper()
	dir := t.TempDir()
	runner := Runner{Paths: map[string]string{}, Versions: map[string]string{}}
	for program, printed := range versions {
		path := filepath.Join(dir, program)
		if err := os.WriteFile(path, nil, 0o755); err != nil {
			t.Fatalf("write %s: %v", path, err)
		}
		runner.Paths[program] = path
		runner.Versions[program] = printed
	}
	return runner
}
