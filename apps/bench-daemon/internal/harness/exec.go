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

// Run runs program with args and returns the first part of what it printed,
// standard error included, because some harnesses print their version there.
func (r ExecRunner) Run(ctx context.Context, program string, args ...string) (string, error) {
	searched := r.searchDirs()

	path, err := lookup(program, searched)
	if err != nil {
		return "", err
	}

	command := exec.CommandContext(ctx, path, args...)
	command.Env = append(os.Environ(), "PATH="+strings.Join(searched, string(os.PathListSeparator)))

	var printed limitedBuffer
	command.Stdout = &printed
	command.Stderr = &printed
	command.WaitDelay = killedProgramGrace
	if err := command.Run(); err != nil {
		return "", fmt.Errorf("run %s: %w", program, err)
	}
	return printed.buffer.String(), nil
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
