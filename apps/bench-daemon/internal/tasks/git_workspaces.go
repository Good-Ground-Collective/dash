package tasks

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/missions"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	ledgerFileName = "ledger.json"
	defaultGit     = "git"
	remoteName     = "origin"

	maxGitStderr = 512
)

var gitEnvironment = []string{"GIT_TERMINAL_PROMPT=0", "GIT_ASKPASS=true", "SSH_ASKPASS=true"}

var (
	taskFolderName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]*$`)
)

// GitRunner runs git with env added to the daemon's environment, and answers
// what it printed on standard output and on standard error. harness.ExecRunner
// is one, through Capture.
type GitRunner interface {
	Capture(ctx context.Context, env []string, program string, args ...string) (stdout, stderr []byte, err error)
}

// cloneLocks hands out one lock for each clone, so the git commands that
// change a clone's refs or worktree list never run at once in the same clone.
// The zero value is ready to use.
type cloneLocks struct {
	mu   sync.Mutex
	held map[string]*sync.Mutex
}

// lock waits for the clone's lock and answers the function that gives it up.
func (c *cloneLocks) lock(clone string) func() {
	c.mu.Lock()
	if c.held == nil {
		c.held = map[string]*sync.Mutex{}
	}
	clonesLock, ok := c.held[clone]
	if !ok {
		clonesLock = &sync.Mutex{}
		c.held[clone] = clonesLock
	}
	c.mu.Unlock()

	clonesLock.Lock()
	return clonesLock.Unlock
}

// GitWorkspaces gives each task a folder of its own under Root: a detached
// worktree of a clone of the task's repository, cut from the remote's default
// branch, or an empty scratch folder for a task with no repository. A task
// never runs in the clone itself or in a mission's worktree. Every folder is
// written to a ledger before it is made, so one left behind by a daemon that
// was killed is found and removed by ReleaseAll.
type GitWorkspaces struct {
	// Root holds one folder per task, and the ledger.
	Root string

	// Records is the folder of mission records the hooks write, which says where
	// the bench has clones.
	Records string

	// Git runs git without a shell.
	Git GitRunner

	// Program is the git to run. Empty means git, found on the PATH Git searches.
	Program string

	// LeftoverGrace is how long ReleaseAll lets a runner an earlier daemon left
	// end after asking it to, before it kills it. Zero means 3 seconds.
	LeftoverGrace time.Duration

	ledger *Ledger
	clones cloneLocks
}

// NewGitWorkspaces answers the workspaces for tasks under root, which look for
// clones in the mission records in records and run git with git.
func NewGitWorkspaces(root, records string, git GitRunner) *GitWorkspaces {
	return &GitWorkspaces{
		Root:    root,
		Records: records,
		Git:     git,
		ledger:  &Ledger{Path: filepath.Join(root, ledgerFileName)},
	}
}

// Prepare makes the folder for the task and answers its path. It answers an
// error wrapping ErrNoClone when the task has a repository that no clone on
// the bench belongs to. A folder it could not finish is removed.
func (g *GitWorkspaces) Prepare(ctx context.Context, task standards.TaskAssignedV1) (string, error) {
	taskID := task.Payload.TaskID
	if !taskFolderName.MatchString(taskID) {
		return "", fmt.Errorf("task id %q cannot name a folder", taskID)
	}
	dir := filepath.Join(g.Root, taskID)
	if err := os.MkdirAll(g.Root, 0o700); err != nil {
		return "", fmt.Errorf("make the folder for task %s: %w", taskID, err)
	}
	if kept, err := g.keptFolder(task); err != nil || kept != "" {
		return kept, err
	}

	if task.Payload.Repository == nil || *task.Payload.Repository == "" {
		return g.scratch(ctx, task, dir)
	}
	return g.worktree(ctx, task, *task.Payload.Repository, dir)
}

// keptFolder answers the folder the ledger keeps for a chat that is resumed,
// or nothing for a task that is not, or whose folder is gone.
func (g *GitWorkspaces) keptFolder(task standards.TaskAssignedV1) (string, error) {
	if task.Payload.Kind != chatKind {
		return "", nil
	}
	entries, err := g.ledger.Entries()
	if err != nil {
		return "", err
	}
	for _, entry := range entries {
		if entry.TaskID == task.Payload.TaskID && entry.isChat() && exists(entry.Dir) {
			return entry.Dir, nil
		}
	}
	return "", nil
}

func (g *GitWorkspaces) scratch(ctx context.Context, task standards.TaskAssignedV1, dir string) (string, error) {
	taskID := task.Payload.TaskID
	if err := g.ledger.Add(newEntry(task, dir, "")); err != nil {
		return "", err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", g.abandon(ctx, taskID, fmt.Errorf("make the folder for task %s: %w", taskID, err))
	}
	return dir, nil
}

func (g *GitWorkspaces) worktree(ctx context.Context, task standards.TaskAssignedV1, repository, dir string) (string, error) {
	taskID := task.Payload.TaskID
	clone, err := g.findClone(ctx, repository)
	if err != nil {
		return "", err
	}
	if err := g.attach(ctx, clone, task, dir); err != nil {
		return "", g.abandon(ctx, taskID, err)
	}
	return dir, nil
}

// attach adds the task's worktree to the clone, from the remote's default
// branch as just fetched. It holds the clone's lock throughout.
func (g *GitWorkspaces) attach(ctx context.Context, clone string, task standards.TaskAssignedV1, dir string) error {
	defer g.clones.lock(clone)()

	if _, err := g.git(ctx, clone, "fetch", remoteName); err != nil {
		return err
	}
	branch, err := g.defaultBranch(ctx, clone)
	if err != nil {
		return err
	}
	if err := g.ledger.Add(newEntry(task, dir, clone)); err != nil {
		return err
	}
	_, err = g.git(ctx, clone, "worktree", "add", "--detach", dir, "refs/remotes/"+remoteName+"/"+branch)
	return err
}

// abandon removes what a failed Prepare made and answers the failure, joined
// with any trouble removing it.
func (g *GitWorkspaces) abandon(ctx context.Context, taskID string, failure error) error {
	return errors.Join(failure, g.Release(context.WithoutCancel(ctx), taskID))
}

// findClone answers the clone of repository that owns the worktree list, from
// the mission records: the first whose working directory belongs to a
// repository with an origin remote for the one asked for. A record's own
// repository is not consulted, because a mission is filed under its tracker's
// repository, which may differ from the clone it builds in.
// A mission's working directory is often a linked worktree, which goes when the
// mission does, so the clone is the repository that worktree was added to: the
// parent of the shared git directory, or that directory itself for a bare
// repository.
func (g *GitWorkspaces) findClone(ctx context.Context, repository string) (string, error) {
	tried := map[string]bool{}
	for _, record := range missions.ReadRecords(g.Records) {
		if tried[record.Cwd] {
			continue
		}
		tried[record.Cwd] = true

		common, err := g.git(ctx, record.Cwd, "rev-parse", "--path-format=absolute", "--git-common-dir")
		if err != nil {
			continue
		}
		clone := filepath.Clean(common)
		if filepath.Base(clone) == ".git" {
			clone = filepath.Dir(clone)
		}
		remote, err := g.git(ctx, clone, "remote", "get-url", remoteName)
		if err != nil {
			continue
		}
		if slug, ok := GitHubRepository(remote); ok && strings.EqualFold(slug, repository) {
			return clone, nil
		}
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	return "", fmt.Errorf("%w: %s", ErrNoClone, repository)
}

// defaultBranch answers the remote's default branch as the clone last saw it,
// or asks the remote when the clone never recorded one.
func (g *GitWorkspaces) defaultBranch(ctx context.Context, clone string) (string, error) {
	head, err := g.git(ctx, clone, "symbolic-ref", "refs/remotes/"+remoteName+"/HEAD")
	if err == nil {
		if branch, ok := strings.CutPrefix(head, "refs/remotes/"+remoteName+"/"); ok && branch != "" {
			return branch, nil
		}
	}

	listed, askErr := g.git(ctx, clone, "ls-remote", "--symref", remoteName, "HEAD")
	if askErr != nil {
		return "", errors.Join(err, askErr)
	}
	for line := range strings.SplitSeq(listed, "\n") {
		ref, ok := strings.CutPrefix(line, "ref: refs/heads/")
		if !ok {
			continue
		}
		if branch, _, found := strings.Cut(ref, "\t"); found && branch != "" {
			return branch, nil
		}
	}
	return "", fmt.Errorf("find the default branch of %s: the remote names none", remoteName)
}

// Release removes the task's folder and its ledger entry. For a worktree it
// asks the clone to remove it and then to prune what it knows of removed
// ones, so the clone's worktree list no longer shows it. A folder that could
// not be removed stays in the ledger for the next start, and so does the entry
// of a task whose stack is not gone.
func (g *GitWorkspaces) Release(ctx context.Context, taskID string) error {
	entries, err := g.ledger.Entries()
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if entry.TaskID == taskID {
			return g.remove(ctx, entry)
		}
	}
	return nil
}

// Started puts the runner in the task's ledger entry, so the next daemon can
// stop it if this one dies first.
func (g *GitWorkspaces) Started(_ context.Context, taskID string, runner RunnerProcess) error {
	return g.ledger.SetRunner(taskID, runner)
}

// Remember records the chat's session in its ledger entry, so the next daemon
// can resume it.
func (g *GitWorkspaces) Remember(_ context.Context, taskID string, session Session) error {
	return g.ledger.SetSession(taskID, session)
}

// Sessions answers the ledger's entries of chats.
func (g *GitWorkspaces) Sessions(context.Context) ([]LedgerEntry, error) {
	entries, err := g.ledger.Entries()
	if err != nil {
		return nil, err
	}
	return slices.DeleteFunc(entries, func(entry LedgerEntry) bool { return !entry.isChat() }), nil
}

// ReleaseAll removes every folder in the ledger except those of chats, which
// are kept and marked resumable. A runner the ledger records as working in a
// folder is stopped first, and a folder whose runner could not be stopped is
// left, so nothing is removed from under a process still using it.
func (g *GitWorkspaces) ReleaseAll(ctx context.Context) error {
	entries, err := g.ledger.Entries()
	if err != nil {
		return err
	}
	var failures []error
	for _, entry := range entries {
		if entry.Runner != nil {
			if err := stopLeftoverRunner(ctx, *entry.Runner, g.leftoverGrace()); err != nil {
				failures = append(failures, fmt.Errorf("stop the runner of task %s: %w", entry.TaskID, err))
				continue
			}
		}
		if entry.isChat() {
			failures = append(failures, g.ledger.SetSession(entry.TaskID, Session{State: sessionResumable}))
			continue
		}
		failures = append(failures, g.remove(ctx, entry))
	}
	return errors.Join(failures...)
}

func (g *GitWorkspaces) leftoverGrace() time.Duration {
	if g.LeftoverGrace > 0 {
		return g.LeftoverGrace
	}
	return defaultLeftoverGrace
}

// remove takes a worktree or scratch folder away. A failure of `git worktree
// remove` counts only when the folder or the clone's record of it is still
// there afterwards, because the folder is deleted and the record pruned
// whether or not it worked.
func (g *GitWorkspaces) remove(ctx context.Context, entry LedgerEntry) error {
	if filepath.Dir(filepath.Clean(entry.Dir)) != filepath.Clean(g.Root) {
		return errors.Join(
			fmt.Errorf("the ledger names %s for task %s, outside %s, so it was left alone", entry.Dir, entry.TaskID, g.Root),
			g.forget(entry.TaskID),
		)
	}

	cloneKept := entry.Clone != "" && exists(entry.Clone)
	if cloneKept {
		defer g.clones.lock(entry.Clone)()
	}
	var removeErr, pruneErr error
	if cloneKept {
		_, removeErr = g.git(ctx, entry.Clone, "worktree", "remove", "--force", entry.Dir)
	}
	deleteErr := os.RemoveAll(entry.Dir)
	if cloneKept {
		_, pruneErr = g.git(ctx, entry.Clone, "worktree", "prune")
	}

	if failure := errors.Join(deleteErr, pruneErr); failure != nil {
		return fmt.Errorf("remove the folder for task %s: %w", entry.TaskID, errors.Join(removeErr, failure))
	}
	return g.forget(entry.TaskID)
}

func (g *GitWorkspaces) git(ctx context.Context, dir string, args ...string) (string, error) {
	program := g.Program
	if program == "" {
		program = defaultGit
	}
	full := append([]string{"-c", "credential.interactive=never", "-C", dir}, args...)
	printed, stderr, err := g.Git.Capture(ctx, gitEnvironment, program, full...)
	if err != nil {
		if detail := boundedText(stderr, maxGitStderr); detail != "" {
			return "", fmt.Errorf("git %s in %s: %w: %s", args[0], dir, err, detail)
		}
		return "", fmt.Errorf("git %s in %s: %w", args[0], dir, err)
	}
	return strings.TrimSpace(string(printed)), nil
}

// boundedText answers text trimmed, and cut to at most limit bytes without
// splitting a character.
func boundedText(text []byte, limit int) string {
	trimmed := strings.TrimSpace(string(text))
	if len(trimmed) <= limit {
		return trimmed
	}
	cut := limit
	for cut > 0 && !utf8.RuneStart(trimmed[cut]) {
		cut--
	}
	return trimmed[:cut] + "..."
}

func exists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}
