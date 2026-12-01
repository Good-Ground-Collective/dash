package harness

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const (
	maxOutputBytes     = 4096
	killedProgramGrace = 2 * time.Second
)

// ErrNotInstalled means the program is on none of the directories searched.
var ErrNotInstalled = errors.New("the program is not installed")

// ExecRunner runs programs directly, never through a shell, with no input.
// A service starts with a short PATH that lacks where harnesses install
// themselves, so it searches Dirs as well as the PATH it was given.
type ExecRunner struct {
	// Path is the PATH the daemon runs with, a list of directories.
	Path string

	// Dirs are further directories to search after the ones in Path.
	Dirs []string
}

// UserInstallDirs are the directories harnesses commonly install themselves
// into under home, and the system ones a service's short PATH may leave out.
func UserInstallDirs(home string) []string {
	return []string{
		filepath.Join(home, ".local", "bin"),
		filepath.Join(home, ".claude", "local"),
		filepath.Join(home, ".npm-global", "bin"),
		filepath.Join(home, ".bun", "bin"),
		filepath.Join(home, ".cargo", "bin"),
		"/opt/homebrew/bin",
		"/usr/local/bin",
	}
}

// Locate finds program in the directories Run searches and answers its path,
// or ErrNotInstalled when no directory has it.
func (r ExecRunner) Locate(program string) (string, error) {
	return lookup(program, r.searchDirs())
}

// Resolve is Locate followed through symlinks to the file an install actually
// put there, so the path says whether npm, Homebrew or the harness's own
// installer wrote it.
func (r ExecRunner) Resolve(program string) (string, error) {
	found, err := r.Locate(program)
	if err != nil {
		return "", err
	}
	resolved, err := filepath.EvalSymlinks(found)
	if err != nil {
		return "", fmt.Errorf("resolve %s: %w", program, err)
	}
	return resolved, nil
}

// Run runs program with args and returns the first part of what it printed,
// standard error included, because some harnesses print their version there.
func (r ExecRunner) Run(ctx context.Context, program string, args ...string) (string, error) {
	searched := r.searchDirs()

	path, err := lookup(program, searched)
	if err != nil {
		return "", err
	}

	command := exec.CommandContext(ctx, path, args...)
	command.Env = r.Environ()

	var printed limitedBuffer
	command.Stdout = &printed
	command.Stderr = &printed
	command.WaitDelay = killedProgramGrace
	if err := command.Run(); err != nil {
		return "", fmt.Errorf("run %s: %w", program, err)
	}
	return printed.buffer.String(), nil
}

// Environ is the environment a program runs in: the daemon's own, with PATH
// widened to every directory the runner searches.
func (r ExecRunner) Environ() []string {
	return append(os.Environ(), "PATH="+strings.Join(r.searchDirs(), string(os.PathListSeparator)))
}

func (r ExecRunner) searchDirs() []string {
	dirs := filepath.SplitList(r.Path)
	return append(dirs, r.Dirs...)
}

func lookup(program string, dirs []string) (string, error) {
	for _, dir := range dirs {
		if dir == "" || !filepath.IsAbs(dir) {
			continue
		}
		candidate := filepath.Join(dir, program)
		info, err := os.Stat(candidate)
		if err == nil && info.Mode().IsRegular() && info.Mode().Perm()&0o111 != 0 {
			return candidate, nil
		}
	}
	return "", fmt.Errorf("%s: %w", program, ErrNotInstalled)
}

// limitedBuffer keeps the first maxOutputBytes written to it and discards the
// rest, so a program that prints without end cannot fill memory.
type limitedBuffer struct {
	buffer bytes.Buffer
}

func (l *limitedBuffer) Write(p []byte) (int, error) {
	if room := maxOutputBytes - l.buffer.Len(); room > 0 {
		l.buffer.Write(p[:min(room, len(p))])
	}
	return len(p), nil
}
