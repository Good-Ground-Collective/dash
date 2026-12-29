package tasks

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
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

	defaultSaveLimit = 5 * time.Minute
	// defaultRemoveLimit is room for a folder that holds installed
	// dependencies, and short enough that one built to be slow to delete does
	// not keep the bench from claiming work for long.
	defaultRemoveLimit = 2 * time.Minute
	defaultResumeLimit = 15 * time.Minute
)

var gitEnvironment = []string{"GIT_TERMINAL_PROMPT=0", "GIT_ASKPASS=true", "SSH_ASKPASS=true"}

var (
	taskFolderName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]*$`)
)

// GitRunner runs git with env added to the daemon's environment, and answers
// what it printed on standard output and on standard error. harness.ExecRunner
// is one, through Capture and Stream. Capture may cut a long standard output
// short; Stream writes all of it.
type GitRunner interface {
	Capture(ctx context.Context, env []string, program string, args ...string) (stdout, stderr []byte, err error)
	Stream(ctx context.Context, env []string, stdout io.Writer, program string, args ...string) (stderr []byte, err error)
	// Feed is Stream with stdin as git's input.
	Feed(ctx context.Context, env []string, stdin io.Reader, stdout io.Writer, program string, args ...string) (stderr []byte, err error)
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
// was killed is found and removed by ReleaseAll. Before a chat's worktree is
// removed, work in it that exists nowhere else is saved on a branch of the
// clone, which a later folder for the chat gets it back from.
type GitWorkspaces struct {
	// Root holds one folder per task, the ledger and the clones remembered.
	Root string

	// Records is the folder of mission records the hooks write, which says where
	// the bench has clones. Those seen there are remembered in Root.
	Records string

	// Git runs git without a shell.
	Git GitRunner

	// Program is the git to run. Empty means git, found on the PATH Git searches.
	Program string

	// LeftoverGrace is how long ReleaseAll lets a runner an earlier daemon left
	// end after asking it to, before it kills it. Zero means 3 seconds.
	LeftoverGrace time.Duration

	// SaveLimit is how long saving a chat's work may take. A save that takes
	// longer fails, so the folder is kept. Zero means 5 minutes.
	SaveLimit time.Duration

	// RemoveLimit is how long deleting a boxed task's folder may take. What is
	// left then is deleted by a later clean-up. Zero means 2 minutes.
	RemoveLimit time.Duration

	// ResumeLimit is how long making a chat's folder from its saved work may
	// take, which includes what the repository's filters download. Zero means 15
	// minutes.
	ResumeLimit time.Duration

	// Boxes runs git for boxed tasks. Nil means PrepareBoxed makes no clone and
	// the work in a boxed chat's clone cannot be saved.
	Boxes ContainerRunner

	// ImportLimit bounds the pack a boxed save may hand over, and
	// ImportMemoryLimit what git may take at once while checking it. Zero means
	// 2 GiB and 1 GiB.
	ImportLimit       int64
	ImportMemoryLimit int64

	ledger *Ledger
	clones cloneLocks

	// interrupted is what ReleaseAll did with the work of the research tasks
	// that were running.
	interruptedLock sync.Mutex
	interrupted     map[string]HostWork
	// unstopped are the runners ReleaseAll could not stop, by task. It is
	// guarded by interruptedLock too.
	unstopped map[string]RunnerProcess

	// stopRunner stops a runner an earlier daemon left.
	stopRunner func(ctx context.Context, runner RunnerProcess, grace time.Duration) error
}

// NewGitWorkspaces answers the workspaces for tasks under root, which look for
// clones in the mission records in records and run git with git.
func NewGitWorkspaces(root, records string, git GitRunner) *GitWorkspaces {
	return &GitWorkspaces{
		Root:    root,
		Records: records,
		Git:     git,
		ledger:  &Ledger{Path: filepath.Join(root, ledgerFileName)},

		stopRunner: stopLeftoverRunner,
	}
}

// Prepare makes the folder for the task and answers its path. It answers an
// error wrapping ErrNoClone when the task has a repository that no clone on
// the bench belongs to. A folder it could not finish is removed. A chat whose
// folder is gone, or is not one to work in, has what is left of it saved and
// cleared first. So is the folder of a task that is no chat, kept because its
// work could not be saved, before another is made under the same name.
func (g *GitWorkspaces) Prepare(ctx context.Context, task standards.TaskAssignedV1) (string, error) {
	taskID := task.Payload.TaskID
	if !taskFolderName.MatchString(taskID) {
		return "", fmt.Errorf("task id %q cannot name a folder", taskID)
	}
	dir := filepath.Join(g.Root, taskID)
	if err := os.MkdirAll(g.Root, 0o700); err != nil {
		return "", fmt.Errorf("make the folder for task %s: %w", taskID, err)
	}
	held, found, err := g.entry(taskID)
	if err != nil {
		return "", err
	}
	if found && held.Boxed {
		return "", fmt.Errorf("task %s: %w", taskID, ErrBoxedFolder)
	}
	if found && !held.isChat() && (held.Earlier || held.SaveFirst) && g.inRoot(held.Dir) {
		if err := g.clearFolder(ctx, held); err != nil {
			return "", err
		}
	}
	earlier, err := g.earlierChat(task)
	if err != nil {
		return "", err
	}
	if earlier != nil {
		if !earlier.Disposable && exists(earlier.Dir) {
			_, err := g.ledger.Change(taskID, func(entry *LedgerEntry) { entry.Earlier = false })
			return earlier.Dir, err
		}
		if g.inRoot(earlier.Dir) {
			if err := g.clearFolder(ctx, *earlier); err != nil {
				return "", err
			}
		}
	}

	if task.Payload.Repository == nil || *task.Payload.Repository == "" {
		return g.scratch(ctx, task, earlier, dir)
	}
	return g.worktree(ctx, task, earlier, *task.Payload.Repository, dir)
}

// earlierChat answers the ledger entry a chat already has, or nil for a chat
// with none and for a task that is not a chat.
func (g *GitWorkspaces) earlierChat(task standards.TaskAssignedV1) (*LedgerEntry, error) {
	if task.Payload.Kind != chatKind {
		return nil, nil
	}
	entry, held, err := g.entry(task.Payload.TaskID)
	if err != nil || !held || !entry.isChat() {
		return nil, err
	}
	return &entry, nil
}

func (g *GitWorkspaces) entry(taskID string) (LedgerEntry, bool, error) {
	entries, err := g.ledger.Entries()
	if err != nil {
		return LedgerEntry{}, false, err
	}
	index := slices.IndexFunc(entries, func(held LedgerEntry) bool { return held.TaskID == taskID })
	if index < 0 {
		return LedgerEntry{}, false, nil
	}
	return entries[index], true, nil
}

func (g *GitWorkspaces) scratch(ctx context.Context, task standards.TaskAssignedV1, earlier *LedgerEntry, dir string) (string, error) {
	taskID := task.Payload.TaskID
	if err := g.ledger.Add(continuedEntry(task, earlier, dir, "")); err != nil {
		return "", err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", g.abandon(ctx, taskID, earlier != nil, fmt.Errorf("make the folder for task %s: %w", taskID, err))
	}
	return dir, nil
}

// worktree attaches a folder to the clone the chat's work was last in, while
// that is still there, and else to the one findClone answers.
func (g *GitWorkspaces) worktree(ctx context.Context, task standards.TaskAssignedV1, earlier *LedgerEntry, repository, dir string) (string, error) {
	taskID := task.Payload.TaskID
	var clone string
	if earlier != nil && earlier.Clone != "" && exists(earlier.Clone) {
		clone = earlier.Clone
	} else {
		found, err := g.findClone(ctx, repository)
		if err != nil {
			return "", err
		}
		clone = found
	}
	if err := g.attach(ctx, clone, task, earlier, dir); err != nil {
		return "", g.abandon(ctx, taskID, earlier != nil, err)
	}
	return dir, nil
}

// attach adds the task's worktree to the clone, with the work of the branch a
// chat was saved on when there is one, and else from the remote's default
// branch as just fetched. It holds the clone's lock throughout. The entry is
// disposable while the worktree is being added, so that a half-made folder is
// never saved, where it would look like every file deleted, nor resumed in. A
// clone in which git could wait for ever, and so keep the lock, is refused.
func (g *GitWorkspaces) attach(ctx context.Context, clone string, task standards.TaskAssignedV1, earlier *LedgerEntry, dir string) error {
	defer g.clones.lock(clone)()

	common, err := g.git(ctx, clone, "rev-parse", "--path-format=absolute", "--git-common-dir")
	if err != nil {
		return err
	}
	if err := checkRulesInGitFolder(common); err != nil {
		return err
	}
	if _, err := g.git(ctx, clone, "fetch", remoteName); err != nil {
		return err
	}
	start, err := g.startPoint(ctx, clone, task)
	if err != nil {
		return err
	}

	entry := continuedEntry(task, earlier, dir, clone)
	entry.Disposable = true
	entry.FromSaved = strings.HasPrefix(start, branchRefs)
	if err := g.ledger.Add(entry); err != nil {
		return err
	}
	if err := g.addWorktree(ctx, clone, dir, start); err != nil {
		return err
	}
	return g.ledger.SetDisposable(task.Payload.TaskID, false)
}

func (g *GitWorkspaces) startPoint(ctx context.Context, clone string, task standards.TaskAssignedV1) (string, error) {
	if task.Payload.Kind == chatKind {
		saved := branchRefs + savedBranch(task.Payload.TaskID)
		listed, err := g.git(ctx, clone, "for-each-ref", "--format=%(refname)", saved)
		if err != nil {
			return "", err
		}
		if listed == saved {
			isBoxed, err := g.isEnvelope(ctx, clone, saved)
			if err != nil {
				return "", err
			}
			if isBoxed {
				return "", fmt.Errorf("the branch %s: %w", savedBranch(task.Payload.TaskID), ErrBoxedFolder)
			}
			return saved, nil
		}
	}
	branch, err := g.defaultBranch(ctx, clone)
	if err != nil {
		return "", err
	}
	return "refs/remotes/" + remoteName + "/" + branch, nil
}

// continuedEntry is the entry of a task's new folder, with the session, totals
// and stack of the entry a chat had before.
func continuedEntry(task standards.TaskAssignedV1, earlier *LedgerEntry, dir, clone string) LedgerEntry {
	entry := newEntry(task, dir, clone)
	if earlier != nil {
		entry.SessionID, entry.UpdatedAt = earlier.SessionID, earlier.UpdatedAt
		entry.CostUSD, entry.Turns, entry.Seq = earlier.CostUSD, earlier.Turns, earlier.Seq
		entry.Network, entry.Containers, entry.Image = earlier.Network, earlier.Containers, earlier.Image
		entry.RanImage = earlier.RanImage
		entry.Made = earlier.Made
	}
	return entry
}

// abandon removes what a failed Prepare made and answers the failure, joined
// with any trouble removing it. Nothing has run in the folder, so nothing is
// saved. The entry of a chat that had one before stays, so that a daemon that
// is stopping does not cost the chat its session.
func (g *GitWorkspaces) abandon(ctx context.Context, taskID string, held bool, failure error) error {
	entry, found, err := g.entry(taskID)
	if err != nil || !found || !g.inRoot(entry.Dir) {
		return errors.Join(failure, err)
	}
	entry.Disposable = true
	if err := g.ledger.SetDisposable(taskID, true); err != nil {
		return errors.Join(failure, err)
	}
	if err := g.clearFolder(context.WithoutCancel(ctx), entry); err != nil || held {
		return errors.Join(failure, err)
	}
	return errors.Join(failure, g.forget(taskID))
}

// findClone answers the clone of repository that owns the worktree list: the
// first from the mission records whose working directory belongs to a
// repository with an origin remote for the one asked for, and else the most
// recently seen of the remembered clones that still does. A record's own
// repository is not consulted, because a mission is filed under its tracker's
// repository, which may differ from the clone it builds in.
func (g *GitWorkspaces) findClone(ctx context.Context, repository string) (string, error) {
	tried := map[string]bool{}
	for _, record := range missions.ReadRecords(g.Records) {
		if tried[record.Cwd] {
			continue
		}
		tried[record.Cwd] = true

		if clone, slug, ok := g.cloneAt(ctx, record.Cwd); ok && strings.EqualFold(slug, repository) {
			return clone, nil
		}
	}
	if clone, ok := g.rememberedClone(ctx, repository); ok {
		return clone, nil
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

// Release removes the task's folder and its ledger entry, after saving the
// work of a chat's worktree. For a worktree it asks the clone to remove it and
// then to prune what it knows of removed ones, so the clone's worktree list no
// longer shows it. A folder whose work could not be saved, or that could not
// be removed, stays in the ledger for a later clean-up, and so does the entry
// of a task whose stack is not gone.
func (g *GitWorkspaces) Release(ctx context.Context, taskID string) error {
	entry, held, err := g.entry(taskID)
	if err != nil || !held {
		return err
	}
	return g.remove(ctx, entry)
}

// Shelve is Release for a chat that may still be resumed: its ledger entry
// stays, so the resume finds its session and a folder is made for it from the
// saved work. A task that is not a chat with a clone is released, as is a chat
// whose clone and folder are both gone.
func (g *GitWorkspaces) Shelve(ctx context.Context, taskID string) error {
	entry, held, err := g.entry(taskID)
	if err != nil || !held {
		return err
	}
	lost := entry.Clone != "" && !exists(entry.Clone) && !present(entry.Dir)
	if !entry.isChat() || entry.Clone == "" || lost || !g.inRoot(entry.Dir) {
		return g.remove(ctx, entry)
	}
	return g.clearFolder(ctx, entry)
}

// Started puts the runner in the task's ledger entry, so the next daemon can
// stop it if this one dies first.
func (g *GitWorkspaces) Started(_ context.Context, taskID string, runner RunnerProcess) error {
	return g.ledger.SetRunner(taskID, runner)
}

// Remember records the chat's session in its ledger entry, so the next daemon
// can resume it. A runner that could not be stopped stays in the entry, so that
// daemon does not take the folder away from under it.
func (g *GitWorkspaces) Remember(_ context.Context, taskID string, session Session) error {
	runner, left := g.unstoppedRunner(taskID)
	_, err := g.ledger.Change(taskID, func(entry *LedgerEntry) {
		entry.apply(session)
		if left && entry.Runner == nil {
			entry.Runner = &runner
		}
	})
	return err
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
// are kept and marked resumable. A research task's worktree on this machine has
// its work saved first, and stays when that fails, and one with no repository
// that an earlier version of the daemon ran has its files moved aside;
// Interrupted then says so. A chat that was running is dated now, so that
// its time to be resumed starts here; one already resumable keeps its date, or
// daily restarts would keep its folder for ever. A runner the ledger records
// as working in a folder is stopped first, and a folder whose runner could not
// be stopped is left until it can be, so nothing is removed from under a process
// still using it. The worktree of a later run whose clone is gone is removed; an
// earlier version's is kept, as its clone may only be on a disk not mounted. The
// folder of a boxed task the ledger names containers or a network for is kept
// without asking the engine, which the caller has just had remove them: Release
// takes it away once they are gone.
func (g *GitWorkspaces) ReleaseAll(ctx context.Context, now time.Time) error {
	entries, err := g.ledger.Entries()
	if err != nil {
		return err
	}
	var failures []error
	for _, entry := range entries {
		if entry.Boxed && entry.hasStack() && !entry.isChat() && g.Boxes != nil {
			failures = append(failures, fmt.Errorf("task %s: its containers are not known to be gone, so its folder is kept", entry.TaskID))
			continue
		}
		if !entry.isChat() && !entry.Boxed && entry.Clone != "" && !entry.Disposable && (entry.Earlier || exists(entry.Clone)) {
			entry.SaveFirst = true
			if _, err := g.ledger.Change(entry.TaskID, func(held *LedgerEntry) { held.SaveFirst = true }); err != nil {
				failures = append(failures, err)
				continue
			}
		}
		if entry.Runner != nil {
			if err := g.stopRunner(ctx, *entry.Runner, g.leftoverGrace()); err != nil {
				g.leaveRunning(entry)
				failures = append(failures, fmt.Errorf("stop the runner of task %s: %w", entry.TaskID, err))
				continue
			}
		}
		if entry.isChat() {
			failures = append(failures, g.ledger.SetSession(entry.TaskID, restartedSession(entry, now)))
			continue
		}
		failures = append(failures, g.removeInterrupted(ctx, entry))
	}
	return errors.Join(failures...)
}

// removeInterrupted takes away the folder of a task that is no chat, and notes
// what became of the work of one that was saved first or that an earlier
// version of the daemon ran. The entry stays while there is something to tell,
// so that a daemon restarted before Dash has the result says the same.
func (g *GitWorkspaces) removeInterrupted(ctx context.Context, entry LedgerEntry) error {
	if entry.Boxed || (!entry.SaveFirst && !entry.Earlier) || !g.inRoot(entry.Dir) {
		return g.remove(ctx, entry)
	}
	err := g.clearFolder(ctx, entry)
	told := g.noteInterrupted(ctx, entry, err)
	if err != nil || told {
		return err
	}
	return g.forget(entry.TaskID)
}

// restartedSession is what a restart of the daemon records of a chat's entry.
func restartedSession(entry LedgerEntry, now time.Time) Session {
	session := Session{State: sessionResumable}
	if entry.State == sessionRunning {
		session.At = now
	}
	return session
}

func (g *GitWorkspaces) leftoverGrace() time.Duration {
	if g.LeftoverGrace > 0 {
		return g.LeftoverGrace
	}
	return defaultLeftoverGrace
}

// remove takes a task's folder and its ledger entry away.
func (g *GitWorkspaces) remove(ctx context.Context, entry LedgerEntry) error {
	if !g.inRoot(entry.Dir) {
		return errors.Join(
			fmt.Errorf("the ledger names %s for task %s, outside %s, so it was left alone", entry.Dir, entry.TaskID, g.Root),
			g.forget(entry.TaskID),
		)
	}
	if err := g.clearFolder(ctx, entry); err != nil {
		return err
	}
	return g.forget(entry.TaskID)
}

func (g *GitWorkspaces) inRoot(dir string) bool {
	return filepath.Dir(filepath.Clean(dir)) == filepath.Clean(g.Root)
}

// clearFolder takes a worktree or scratch folder away and leaves its ledger
// entry. A scratch folder an earlier version of the daemon made is moved aside
// instead, when it holds anything. A chat's worktree has its work
// saved first, under the same hold of
// the clone's lock, and is then disposable. While the clone cannot be found,
// which may only be a disk that is not mounted, a folder with unsaved work is
// left. A failure of `git worktree remove` counts only when the folder or the
// clone's record of it is still there afterwards, because the folder is
// deleted and the record pruned whether or not it worked. It is not asked
// about a link put where the folder was, which would name another worktree. The
// files of an ended chat with no repository are moved aside too, and a folder is
// left while a runner of an earlier daemon that cannot be stopped is in it.
func (g *GitWorkspaces) clearFolder(ctx context.Context, entry LedgerEntry) error {
	if entry.Boxed {
		return g.clearBoxed(ctx, entry)
	}
	if err := g.stopLeftover(ctx, entry.TaskID); err != nil {
		return err
	}
	if entry.Clone == "" && (entry.Earlier || entry.Ended != nil) && !entry.Disposable {
		_, err := g.keepScratch(entry)
		return err
	}
	cloneKept := entry.Clone != "" && exists(entry.Clone)
	if cloneKept {
		defer g.clones.lock(entry.Clone)()
	}

	if entry.savesWork() {
		if err := g.save(ctx, entry, cloneKept); err != nil {
			return fmt.Errorf("save the work of task %s, so its folder is kept: %w", entry.TaskID, err)
		}
	}

	info, statErr := os.Lstat(entry.Dir)
	isFolder := statErr == nil && info.IsDir()
	if isFolder {
		restoreOwnerAccess(entry.Dir)
	}
	var removeErr, pruneErr error
	if cloneKept && (isFolder || errors.Is(statErr, os.ErrNotExist)) {
		_, removeErr = g.git(ctx, entry.Clone, "worktree", "remove", "--force", "--force", entry.Dir)
	}
	deleteErr := os.RemoveAll(entry.Dir)
	if cloneKept {
		_, pruneErr = g.git(ctx, entry.Clone, "worktree", "prune")
	}

	if failure := errors.Join(deleteErr, pruneErr); failure != nil {
		return fmt.Errorf("remove the folder for task %s: %w", entry.TaskID, errors.Join(removeErr, failure))
	}
	return nil
}

// save saves the worktree's work and records, with its being saved, where the
// commits the task made are: the folder that tells is removed next. Not finding
// that out does not keep the folder, as nothing of it is lost.
func (g *GitWorkspaces) save(ctx context.Context, entry LedgerEntry, cloneKept bool) error {
	if !cloneKept {
		if present(entry.Dir) {
			return fmt.Errorf("its clone %s is gone", entry.Clone)
		}
		return nil
	}
	saver := workSaver{git: g.Git, program: g.program()}
	err := within(ctx, cmp.Or(g.SaveLimit, defaultSaveLimit), func(ctx context.Context) error {
		return saver.save(ctx, entry.Clone, entry.Dir, savedBranch(entry.TaskID))
	})
	if err != nil {
		return err
	}

	made := MadeCommits{Unnamed: true}
	err = within(ctx, namingLimit, func(ctx context.Context) error {
		found, err := saver.madeCommits(ctx, entry.Clone, entry.Dir, entry.TaskID)
		if err == nil {
			made = found
		}
		return err
	})
	if err != nil && ctx.Err() != nil {
		return ctx.Err()
	}
	_, err = g.ledger.Change(entry.TaskID, func(saved *LedgerEntry) {
		saved.Disposable = true
		if saved.Made = made.after(saved.Made); saved.Made.isEmpty() && !saved.Earlier {
			saved.Made = nil
		}
	})
	return err
}

// within runs work with a context that ends after limit, and says so in the
// error when that is what stopped it.
func within(ctx context.Context, limit time.Duration, work func(context.Context) error) error {
	limited, cancel := context.WithTimeout(ctx, limit)
	defer cancel()

	err := work(limited)
	if err != nil && limited.Err() != nil && ctx.Err() == nil {
		return fmt.Errorf("stopped at its time limit of %s: %w", limit, err)
	}
	return err
}

func (g *GitWorkspaces) program() string {
	return cmp.Or(g.Program, defaultGit)
}

func (g *GitWorkspaces) git(ctx context.Context, dir string, args ...string) (string, error) {
	full := append([]string{"-c", "credential.interactive=never", "-C", dir}, args...)
	printed, stderr, err := g.Git.Capture(ctx, gitEnvironment, g.program(), full...)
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

// present says whether anything, a link included, is or may be at path.
func present(path string) bool {
	_, err := os.Lstat(path)
	return !errors.Is(err, os.ErrNotExist)
}
