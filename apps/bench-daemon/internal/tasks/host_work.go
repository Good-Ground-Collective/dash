package tasks

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	// endedFilesFolder holds, under Root, the files of chats with no repository that
	// were ended. No clean-up touches it.
	endedFilesFolder = "kept"

	maxBranchesNamed = 5
)

// errRunnerLeft means the runner an earlier daemon left in a task's folder
// could not be stopped, so the folder may still be written to.
var errRunnerLeft = errors.New("the runner an earlier daemon left cannot be stopped")

// HostWork is what became of the work of a task that was run outside a
// container.
type HostWork struct {
	// Clone is the owner's clone the work was in, empty for a task with no
	// repository.
	Clone string `json:"clone,omitempty"`
	// Branches are the branches of the clone that hold saved work.
	Branches []string `json:"branches,omitempty"`
	// Made are the branches of the clone the task's own commits are on, and
	// Unnamed says it may have made commits there that no branch can be named
	// for.
	Made    []string `json:"made,omitempty"`
	Unnamed bool     `json:"unnamed,omitempty"`
	// Unlisted says the clone could not be asked for its branches.
	Unlisted bool `json:"unlisted,omitempty"`
	// Files is where the files of a task with no repository were moved.
	Files string `json:"files,omitempty"`
	// Folder is the task's folder, left in place since its work could not be
	// saved.
	Folder string `json:"folder,omitempty"`
	// Running says Folder is left in place since the runner working in it could
	// not be stopped.
	Running bool `json:"running,omitempty"`
	// Unsaved says the work could not be saved and the folder it was in is gone.
	Unsaved bool `json:"unsaved,omitempty"`
	// Reported says Dash has taken the result that told of this.
	Reported bool `json:"reported,omitempty"`
}

// described says where the task's work is, for the owner to read, or nothing
// when there was nothing to keep.
func (w HostWork) described(taskID string, chat bool) string {
	switch {
	case w.Running:
		return fmt.Sprintf("Its runner could not be stopped, so its folder was left at %s. %s", w.Folder, w.describedRetry("Once the runner has ended", taskID, chat))
	case w.Folder != "":
		return fmt.Sprintf("Its work could not be saved, so its folder is kept at %s. %s", w.Folder, w.describedRetry("Once it can", taskID, chat))
	case w.Files != "":
		return fmt.Sprintf("It has no repository to save on a branch, so its files are kept in %s.", w.Files)
	}
	said := slices.DeleteFunc([]string{w.describedSaved(taskID), w.describedMade()}, func(part string) bool { return part == "" })
	return strings.Join(said, " ")
}

// describedRetry says when the bench tries a folder it left again, and where
// the work goes once it can. A chat's folder is tried while the daemon runs,
// and a research task's only as a daemon starts.
func (w HostWork) describedRetry(once, taskID string, chat bool) string {
	when := "when the bench daemon next starts"
	if chat {
		when = "every hour, and when the bench daemon next starts"
	}
	if w.Clone == "" {
		return fmt.Sprintf("The bench tries again %s. %s, it moves the files to %s.", when, once, filepath.Join(filepath.Dir(w.Folder), endedFilesFolder))
	}
	return fmt.Sprintf("The bench tries again %s. %s, it saves what is unsaved there on the branch %s of the clone at %s and removes the folder.", when, once, savedBranch(taskID), w.Clone)
}

func (w HostWork) describedSaved(taskID string) string {
	switch {
	case w.Unsaved:
		return fmt.Sprintf("Its work could not be saved, and its folder is gone. Any commits it made may still be in the clone at %s.", w.Clone)
	case w.Unlisted:
		return fmt.Sprintf("The clone at %s cannot be read now. Any saved work is on its branch %s.", w.Clone, savedBranch(taskID))
	case slices.Equal(w.Branches, []string{savedBranch(taskID)}):
		return fmt.Sprintf("Its unsaved work is on the branch %s of the clone at %s.", savedBranch(taskID), w.Clone)
	case len(w.Branches) > 0:
		return fmt.Sprintf("Its unsaved work is on these branches of the clone at %s: %s.", w.Clone, listedBranches(w.Branches))
	}
	return ""
}

func (w HostWork) describedMade() string {
	switch {
	case len(w.Made) == 1:
		return fmt.Sprintf("Commits it made are on the branch %s of the clone at %s.", listedBranches(w.Made), w.Clone)
	case len(w.Made) > 1:
		return fmt.Sprintf("Commits it made are on these branches of the clone at %s: %s.", w.Clone, listedBranches(w.Made))
	case w.Unsaved:
		return ""
	case w.Unnamed && w.Clone == "":
		return "This bench has no record of its work."
	case w.Unnamed:
		return fmt.Sprintf("The bench holds no unsaved work of it. Any commits it made are in the clone at %s.", w.Clone)
	}
	return ""
}

// listedBranches lists branch names for a message, a few of them, each without
// characters that do not show and cut to a readable length.
func listedBranches(names []string) string {
	var shown []string
	for _, name := range names[:min(len(names), maxBranchesNamed)] {
		shown = append(shown, shownBranch(name))
	}
	list := strings.Join(shown, ", ")
	if len(names) > maxBranchesNamed {
		list += " and others"
	}
	return list
}

// endedMessage is the result of a task that cannot move into a container.
func (w HostWork) endedMessage(taskID string, chat bool) string {
	work := w.described(taskID, chat)
	if work == "" {
		work = "There was nothing unsaved."
	}
	ended := "This task was started outside a container and cannot move into one, so it has ended. Run it again. "
	if chat {
		ended = "This chat was started outside a container and cannot move into one, so it has ended. Start a new chat. "
	}
	return ended + work
}

// EndHostWork answers nil for a task that may carry on in a container. A task
// whose folder, saved branch or session is that of a run outside one cannot: its
// work is saved, its folder removed, and what became of it is recorded and
// answered, the same each time it is asked until HostWorkEnded. A chat's folder
// whose work cannot be saved stays, and is saved again each time. sharedSession
// says the chat's session is in the bench-wide state folders. It fetches
// nothing, and needs neither the clone nor the folder to be there still.
func (g *GitWorkspaces) EndHostWork(ctx context.Context, task standards.TaskAssignedV1, sharedSession bool) (*HostWork, error) {
	taskID := task.Payload.TaskID
	entry, held, err := g.entry(taskID)
	if err != nil {
		return nil, err
	}
	switch {
	case !held:
		work, err := g.hostBranch(ctx, task)
		if err == nil && work == nil && sharedSession {
			work, err = g.forgottenWork(ctx, task)
		}
		return work, err
	case entry.Ended != nil && entry.Ended.Folder == "":
		return entry.Ended, nil
	case entry.Boxed && !sharedSession:
		return nil, nil
	case !g.inRoot(entry.Dir):
		return nil, fmt.Errorf("the ledger names %s for task %s, outside %s", entry.Dir, taskID, g.Root)
	}
	if !entry.isChat() && !entry.Boxed {
		entry.SaveFirst = true
		if _, err := g.ledger.Change(taskID, func(changed *LedgerEntry) { changed.SaveFirst = true }); err != nil {
			return nil, err
		}
	}

	work := HostWork{Clone: entry.Clone}
	if entry.Clone == "" && !entry.Boxed && (!entry.Disposable || entry.Moved != "") {
		if err = g.stopLeftover(ctx, taskID); err == nil {
			work.Files, err = g.keepScratch(entry)
		}
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		if err != nil {
			work.Folder = entry.Dir
		}
	} else {
		err = g.clearFolder(ctx, entry)
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		if err != nil && !g.isSaved(taskID) {
			if present(entry.Dir) {
				work.Folder = entry.Dir
			} else {
				work.Unsaved = entry.Clone != ""
			}
		}
	}
	work.Running = work.Folder != "" && errors.Is(err, errRunnerLeft)
	if work.Folder == "" {
		g.listSaved(context.WithoutCancel(ctx), &work, taskID)
	}

	if _, err := g.ledger.Change(taskID, func(changed *LedgerEntry) { changed.Ended = &work }); err != nil {
		return nil, err
	}
	return &work, nil
}

// HostWorkEnded notes that Dash has taken the result of a chat EndHostWork
// ended. Its entry goes, unless its folder still waits to be saved.
func (g *GitWorkspaces) HostWorkEnded(ctx context.Context, taskID string) error {
	entry, held, err := g.entry(taskID)
	if err != nil || !held {
		return err
	}
	if entry.Ended != nil {
		if _, err := g.ledger.Change(taskID, func(changed *LedgerEntry) { changed.Ended.Reported = true }); err != nil {
			return err
		}
		if entry.Ended.Folder != "" {
			return nil
		}
	}
	return g.remove(ctx, entry)
}

// Interrupted answers what ReleaseAll did with the work of a task that was
// running and is no chat, and false when there was nothing to keep.
func (g *GitWorkspaces) Interrupted(taskID string) (HostWork, bool) {
	g.interruptedLock.Lock()
	defer g.interruptedLock.Unlock()
	work, found := g.interrupted[taskID]
	return work, found
}

// ForgetInterrupted drops the entries ReleaseAll kept to tell of tasks Dash no
// longer says the bench holds. A folder still waiting to be saved stays.
func (g *GitWorkspaces) ForgetInterrupted(ctx context.Context, held []string) error {
	g.interruptedLock.Lock()
	var gone []string
	for taskID, work := range g.interrupted {
		if work.Folder == "" && !slices.Contains(held, taskID) {
			gone = append(gone, taskID)
		}
	}
	g.interruptedLock.Unlock()

	var failures []error
	for _, taskID := range gone {
		failures = append(failures, g.Release(ctx, taskID))
	}
	return errors.Join(failures...)
}

// noteInterrupted notes where the work of an interrupted task is, after its
// folder was cleared with the failure given, and answers whether there is
// anything to tell.
func (g *GitWorkspaces) noteInterrupted(ctx context.Context, entry LedgerEntry, failure error) bool {
	if held, found, err := g.entry(entry.TaskID); err == nil && found {
		entry = held
	}
	work := HostWork{Clone: entry.Clone}
	switch {
	case failure != nil && !entry.Disposable && present(entry.Dir):
		work.Folder = entry.Dir
	case entry.Moved != "":
		work.Files = entry.Moved
	default:
		g.listSaved(ctx, &work, entry.TaskID)
		work.Unnamed = work.Unnamed && entry.Made != nil
		work.Unsaved = failure != nil && !entry.Disposable && entry.Clone != ""
	}
	if work.described(entry.TaskID, false) == "" {
		return false
	}
	g.tellInterrupted(entry.TaskID, work)
	return true
}

func (g *GitWorkspaces) tellInterrupted(taskID string, work HostWork) {
	g.interruptedLock.Lock()
	defer g.interruptedLock.Unlock()
	if g.interrupted == nil {
		g.interrupted = map[string]HostWork{}
	}
	g.interrupted[taskID] = work
}

// leaveRunning notes that the runner an earlier daemon left could not be
// stopped, so that nothing takes its folder away while it may still write
// there. A task that is no chat and whose work is kept is told of too.
func (g *GitWorkspaces) leaveRunning(entry LedgerEntry) {
	g.interruptedLock.Lock()
	if g.unstopped == nil {
		g.unstopped = map[string]RunnerProcess{}
	}
	g.unstopped[entry.TaskID] = *entry.Runner
	g.interruptedLock.Unlock()

	if !entry.isChat() && (entry.SaveFirst || entry.Earlier) && !entry.Disposable && present(entry.Dir) {
		g.tellInterrupted(entry.TaskID, HostWork{Clone: entry.Clone, Folder: entry.Dir, Running: true})
	}
}

// stopLeftover tries again to stop a runner ReleaseAll could not stop. It
// answers errRunnerLeft while that runner may still write in the task's folder.
func (g *GitWorkspaces) stopLeftover(ctx context.Context, taskID string) error {
	g.interruptedLock.Lock()
	runner, left := g.unstopped[taskID]
	g.interruptedLock.Unlock()
	if !left {
		return nil
	}
	if err := g.stopRunner(ctx, runner, g.leftoverGrace()); err != nil {
		return fmt.Errorf("%w, so the folder of task %s is left: %w", errRunnerLeft, taskID, err)
	}

	g.interruptedLock.Lock()
	delete(g.unstopped, taskID)
	g.interruptedLock.Unlock()
	_, err := g.ledger.Change(taskID, func(changed *LedgerEntry) { changed.Runner = nil })
	return err
}

// unstoppedRunner answers the runner of the task that could not be stopped,
// and false when there is none.
func (g *GitWorkspaces) unstoppedRunner(taskID string) (RunnerProcess, bool) {
	g.interruptedLock.Lock()
	defer g.interruptedLock.Unlock()
	runner, left := g.unstopped[taskID]
	return runner, left
}

// isSaved says whether the entry says nothing in its folder is left to save.
func (g *GitWorkspaces) isSaved(taskID string) bool {
	entry, held, err := g.entry(taskID)
	return err == nil && held && entry.Disposable
}

// hostBranch answers the work of a chat the ledger does not know, whose clone
// holds a saved branch a run outside a container left.
func (g *GitWorkspaces) hostBranch(ctx context.Context, task standards.TaskAssignedV1) (*HostWork, error) {
	repository := task.Payload.Repository
	if task.Payload.Kind != chatKind || repository == nil || *repository == "" {
		return nil, nil
	}
	clone, err := g.findClone(ctx, *repository)
	if errors.Is(err, ErrNoClone) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	saved, tip, err := g.savedTip(ctx, clone, task.Payload.TaskID)
	if err != nil || tip == "" {
		return nil, err
	}
	isEnvelope, err := g.isEnvelope(ctx, clone, saved)
	if err != nil || isEnvelope {
		return nil, err
	}
	return &HostWork{Clone: clone, Branches: []string{savedBranch(task.Payload.TaskID)}}, nil
}

// forgottenWork answers what can be said of a chat with nothing in the ledger
// and no saved branch: any commits it made are still in the clone, when there is
// one.
func (g *GitWorkspaces) forgottenWork(ctx context.Context, task standards.TaskAssignedV1) (*HostWork, error) {
	work := &HostWork{Unnamed: true}
	repository := task.Payload.Repository
	if repository == nil || *repository == "" {
		return work, nil
	}
	clone, err := g.findClone(ctx, *repository)
	if err != nil && !errors.Is(err, ErrNoClone) {
		return nil, err
	}
	work.Clone = clone
	return work, nil
}

// listSaved names in work the branches of its clone that hold the task's saved
// work, and those the task's own commits are on.
func (g *GitWorkspaces) listSaved(ctx context.Context, work *HostWork, taskID string) {
	if work.Clone == "" {
		return
	}
	var made MadeCommits
	entry, held, err := g.entry(taskID)
	isLookedAt := err == nil && held && (entry.Made != nil || !entry.Earlier)
	if isLookedAt && entry.Made != nil {
		made = *entry.Made
	}
	saved := branchRefs + savedBranch(taskID)
	listed, err := g.listRefs(ctx, work.Clone, append([]string{saved, saved + "-*"}, made.Refs...))
	if err != nil {
		work.Unlisted, work.Made = true, branchNames(made.Refs)
		return
	}

	isMade := func(ref string) bool { return slices.Contains(made.Refs, ref) }
	for _, ref := range listed {
		if !isMade(ref) {
			work.Branches = append(work.Branches, strings.TrimPrefix(ref, branchRefs))
		}
	}
	work.Made = branchNames(slices.DeleteFunc(slices.Clone(made.Refs), func(ref string) bool { return !slices.Contains(listed, ref) }))

	isBoxed := held && entry.Boxed
	mayHaveMore := !isLookedAt || made.Unnamed || len(made.Refs) > 0
	work.Unnamed = !isBoxed && mayHaveMore && len(work.Branches) == 0 && len(work.Made) == 0
}

// listRefs answers those of the refs, or patterns of refs, that the owner's
// clone has.
func (g *GitWorkspaces) listRefs(ctx context.Context, clone string, refs []string) ([]string, error) {
	if !exists(clone) || g.inBoxedFolder(clone) {
		return nil, fmt.Errorf("the clone %s cannot be read", clone)
	}
	listed, err := g.git(ctx, clone, append([]string{"for-each-ref", "--format=%(refname)"}, refs...)...)
	return strings.Fields(listed), err
}

// keepScratch takes the folder of a task with no repository away without losing
// what is in it: an empty one is removed, and any other is moved to endedFilesFolder,
// whose new path it answers. The entry is then disposable. A folder already gone
// is answered with where the entry says it was moved, as a daemon can stop just
// after the move.
func (g *GitWorkspaces) keepScratch(entry LedgerEntry) (string, error) {
	var moved string
	info, err := os.Lstat(entry.Dir)
	switch {
	case errors.Is(err, fs.ErrNotExist):
		if entry.Moved != "" && present(entry.Moved) {
			moved = entry.Moved
		}
	case err != nil:
		return "", err
	default:
		var held []os.DirEntry
		if info.IsDir() {
			restoreOwnerAccess(entry.Dir)
			held, err = os.ReadDir(entry.Dir)
		}
		if info.IsDir() && err == nil && len(held) == 0 {
			if err := os.Remove(entry.Dir); err != nil {
				return "", err
			}
			break
		}
		if moved, err = g.moveToKept(entry); err != nil {
			return "", err
		}
	}
	return moved, g.ledger.SetDisposable(entry.TaskID, true)
}

func (g *GitWorkspaces) moveToKept(entry LedgerEntry) (string, error) {
	kept := filepath.Join(g.Root, endedFilesFolder)
	if err := os.MkdirAll(kept, 0o700); err != nil {
		return "", fmt.Errorf("make the folder to keep files in: %w", err)
	}
	moved := filepath.Join(kept, entry.TaskID)
	if present(moved) {
		moved += "-" + rand.Text()
	}
	if _, err := g.ledger.Change(entry.TaskID, func(changed *LedgerEntry) { changed.Moved = moved }); err != nil {
		return "", err
	}
	if err := os.Rename(entry.Dir, moved); err != nil {
		return "", fmt.Errorf("keep the files of task %s: %w", entry.TaskID, err)
	}
	return moved, nil
}
