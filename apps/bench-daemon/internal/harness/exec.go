package harness

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

const (
	maxOutputBytes     = 4096
	maxListingBytes    = 1 << 20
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

	// Dir is the folder Output runs the program in, the daemon's own when empty.
	Dir string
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

// WithDirs answers a runner that searches dirs before the directories this one
// searches, and so puts them first on the PATH of what it runs.
func (r ExecRunner) WithDirs(dirs ...string) ExecRunner {
	first := append(slices.Clone(dirs), filepath.SplitList(r.Path)...)
	return ExecRunner{Path: strings.Join(first, string(os.PathListSeparator)), Dirs: r.Dirs, Dir: r.Dir}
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

// Run runs program and returns the first part of what it printed.
// The program is a name searched for or an absolute path. Standard error is
// included in the output, because some harnesses print their version there.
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

// Output runs program with args and returns what it printed on standard
// output alone, up to a megabyte, for a program whose output is data to parse
// rather than a line to show.
func (r ExecRunner) Output(ctx context.Context, program string, args ...string) ([]byte, error) {
	path, err := lookup(program, r.searchDirs())
	if err != nil {
		return nil, err
	}

	command := exec.CommandContext(ctx, path, args...)
	command.Env = r.Environ()
	command.Dir = r.Dir

	printed := limitedBuffer{limit: maxListingBytes}
	command.Stdout = &printed
	command.WaitDelay = killedProgramGrace
	if err := command.Run(); err != nil {
		return nil, fmt.Errorf("run %s: %w", program, err)
	}
	return printed.buffer.Bytes(), nil
}

// Capture runs program with args in the daemon's environment with env added
// to it, and answers what it printed on standard output, up to a megabyte, and
// what it printed on standard error, up to the same limit as Run. A program
// that fails answers its error and what it printed on standard error.
func (r ExecRunner) Capture(ctx context.Context, env []string, program string, args ...string) (stdout, stderr []byte, err error) {
	out := limitedBuffer{limit: maxListingBytes}
	stderr, err = r.stream(ctx, env, &out, (*exec.Cmd).Run, program, args...)
	if err != nil {
		return nil, stderr, err
	}
	return out.buffer.Bytes(), stderr, nil
}

// Stream is Capture writing all of standard output to stdout, for a listing
// that must not be cut short. When ctx ends, so does everything the program
// started. The program has no terminal, so it cannot ask for a password on one.
func (r ExecRunner) Stream(ctx context.Context, env []string, stdout io.Writer, program string, args ...string) (stderr []byte, err error) {
	return r.stream(ctx, env, stdout, runInGroup(ctx), program, args...)
}

// Feed is Stream with stdin as the program's input.
func (r ExecRunner) Feed(ctx context.Context, env []string, stdin io.Reader, stdout io.Writer, program string, args ...string) (stderr []byte, err error) {
	run := runInGroup(ctx)
	return r.stream(ctx, env, stdout, func(command *exec.Cmd) error {
		command.Stdin = stdin
		return run(command)
	}, program, args...)
}

// runInGroup runs a command as the leader of a process group, which is killed
// when ctx has ended.
func runInGroup(ctx context.Context) func(*exec.Cmd) error {
	return func(command *exec.Cmd) error {
		leadGroup(command)
		err := command.Run()
		if ctx.Err() != nil {
			killGroup(command)
		}
		return err
	}
}

func (r ExecRunner) stream(ctx context.Context, env []string, stdout io.Writer, run func(*exec.Cmd) error, program string, args ...string) (stderr []byte, err error) {
	path, err := lookup(program, r.searchDirs())
	if err != nil {
		return nil, err
	}

	command := exec.CommandContext(ctx, path, args...)
	command.Env = append(r.Environ(), env...)

	errs := limitedBuffer{}
	command.Stdout = stdout
	command.Stderr = &errs
	command.WaitDelay = killedProgramGrace
	if err := run(command); err != nil {
		return errs.buffer.Bytes(), fmt.Errorf("run %s: %w", program, err)
	}
	return errs.buffer.Bytes(), nil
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
	if filepath.IsAbs(program) {
		if isExecutable(program) {
			return program, nil
		}
		return "", fmt.Errorf("%s: %w", program, ErrNotInstalled)
	}
	for _, dir := range dirs {
		if dir == "" || !filepath.IsAbs(dir) {
			continue
		}
		candidate := filepath.Join(dir, program)
		if isExecutable(candidate) {
			return candidate, nil
		}
	}
	return "", fmt.Errorf("%s: %w", program, ErrNotInstalled)
}

func isExecutable(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.Mode().IsRegular() && info.Mode().Perm()&0o111 != 0
}

// limitedBuffer keeps the first limit bytes written to it (maxOutputBytes when
// zero) and discards the rest, so a program that prints without end cannot
// fill memory.
type limitedBuffer struct {
	buffer bytes.Buffer
	limit  int
}

func (l *limitedBuffer) Write(p []byte) (int, error) {
	limit := l.limit
	if limit == 0 {
		limit = maxOutputBytes
	}
	if room := limit - l.buffer.Len(); room > 0 {
		l.buffer.Write(p[:min(room, len(p))])
	}
	return len(p), nil
}
