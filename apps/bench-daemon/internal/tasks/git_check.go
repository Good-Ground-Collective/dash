package tasks

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

const (
	defaultGitVersionTimeout = 10 * time.Second
	gitVersionAttempts       = 2
	// gitPassLasts is how long a git that passed is not asked its version again.
	// It is short of forever because a shim, such as /usr/bin/git on macOS, keeps
	// its own modification time when the git behind it changes.
	gitPassLasts  = time.Hour
	gitPipeDelay  = time.Second
	maxGitReason  = 500
	gitNotChecked = "Taking no tasks: the toolchain record cannot be read, so the git a run would use cannot be checked. Run bench-daemon install."
)

// GitCheck keeps the bench from taking tasks while the git a run would use is
// too old to be kept from the bench's credential helpers. An older git ignores
// the settings the run is given for that, and asks the bench's own helpers.
//
// Only a pass is remembered, so an upgraded git clears a block at the next look.
type GitCheck struct {
	// Env answers the directories that go first on a runner's PATH.
	Env EnvSource

	// Environ answers the daemon's environment, which each runner inherits. Nil
	// means os.Environ.
	Environ func() []string

	// Clock is the current time. Nil means time.Now.
	Clock func() time.Time

	// Timeout bounds one `git --version`. Zero means 10 seconds.
	Timeout time.Duration

	mu     sync.Mutex
	passed map[string]gitPass
}

// gitPass is a git that was new enough, as it was when it was asked.
type gitPass struct {
	modified time.Time
	at       time.Time
}

// Blocker says whether the git a run would use keeps the bench from taking
// tasks. One check runs at a time. A toolchain that lacks Node or Claude is not
// looked into, since its tasks fail before any git runs for them.
func (c *GitCheck) Blocker(ctx context.Context) (reason string, blocked bool) {
	c.mu.Lock()
	defer c.mu.Unlock()

	environment, err := c.Env.Environment(ctx)
	if errors.Is(err, ErrRecordUnreadable) {
		return gitNotChecked, true
	}
	if err != nil {
		return "", false
	}

	inherited := c.environ()
	for _, path := range runnerPaths(environment, inherited) {
		if reason := c.check(ctx, path, inherited); reason != "" {
			return truncated(reason, maxGitReason), true
		}
	}
	return "", false
}

// runnerPaths are the PATHs a runner can be given: a task's and, on a bench with
// flight-rules, a mission's.
func runnerPaths(environment Environment, inherited []string) []string {
	paths := []string{runnerPath(environment.ToolDirs, nil, inherited)}
	if environment.FlightRulesPath != "" {
		mission := &missionRun{programDir: filepath.Dir(environment.FlightRulesPath)}
		paths = append(paths, runnerPath(environment.ToolDirs, mission, inherited))
	}
	return slices.Compact(paths)
}

// check answers why the first git on path keeps the bench from taking tasks, or
// empty when it does not. A git that passed before and is unchanged keeps its
// pass when it cannot be asked again.
func (c *GitCheck) check(ctx context.Context, path string, inherited []string) string {
	git, err := harness.ExecRunner{Path: path}.Locate("git")
	if err != nil {
		return "Taking no tasks: there is no git on the PATH of a run: " + toolchain.GitFix()
	}
	info, err := os.Stat(git)
	if err != nil {
		return unreadableGit(git)
	}
	last, seen := c.passed[git]
	unchanged := seen && last.modified.Equal(info.ModTime())
	if unchanged && c.now().Sub(last.at) < gitPassLasts {
		return ""
	}

	version, tooOld, err := c.version(ctx, git, append(slices.Clone(inherited), "PATH="+path))
	if err != nil && unchanged {
		return ""
	}
	if err != nil {
		return unreadableGit(git)
	}
	if tooOld {
		delete(c.passed, git)
		return fmt.Sprintf("Taking no tasks: git %s at %s is too old: %s", version, harness.ShortPath(git), toolchain.GitFix())
	}
	if c.passed == nil {
		c.passed = map[string]gitPass{}
	}
	c.passed[git] = gitPass{modified: info.ModTime(), at: c.now()}
	return ""
}

func unreadableGit(git string) string {
	return fmt.Sprintf("Taking no tasks: the version of git at %s cannot be read: %s", harness.ShortPath(git), toolchain.GitFix())
}

// version asks git its version, and once more when it does not answer, so that a
// briefly busy bench is not blocked.
func (c *GitCheck) version(ctx context.Context, git string, env []string) (version string, tooOld bool, err error) {
	for range gitVersionAttempts {
		version, tooOld, err = c.ask(ctx, git, env)
		if err == nil {
			break
		}
	}
	return version, tooOld, err
}

func (c *GitCheck) ask(ctx context.Context, git string, env []string) (version string, tooOld bool, err error) {
	timeout := c.Timeout
	if timeout == 0 {
		timeout = defaultGitVersionTimeout
	}
	call, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	command := exec.CommandContext(call, git, "--version")
	command.Env = env
	command.WaitDelay = gitPipeDelay
	printed, err := command.Output()
	if err != nil {
		return "", false, fmt.Errorf("run git: %w", err)
	}
	return toolchain.CheckGit(strings.TrimSpace(string(printed)))
}

func (c *GitCheck) environ() []string {
	if c.Environ == nil {
		return os.Environ()
	}
	return c.Environ()
}

func (c *GitCheck) now() time.Time {
	if c.Clock == nil {
		return time.Now()
	}
	return c.Clock()
}

func truncated(text string, limit int) string {
	runes := []rune(text)
	if len(runes) <= limit {
		return text
	}
	return string(runes[:limit])
}
