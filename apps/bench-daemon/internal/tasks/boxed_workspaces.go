package tasks

import (
	"cmp"
	"context"
	"crypto/rand"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	// boxedMark is in the name of every boxed task's folder under Root, and of
	// no other folder there, as a task id holds no dot.
	boxedMark        = ".boxed-"
	boxedBundle      = ".dash-bundle"
	boxedShallow     = ".dash-shallow"
	maxMakeOutput    = 4 << 10
	envelopeTrailer  = "Dash-Boxed-Save"
	envelopeFileName = "SAVED-BY-DASH.txt"
)

//go:embed boxed_git.js
var boxedGitScript string

var (
	// ErrBoxedFolder means the task's folder, or its saved work, is a boxed
	// task's, which nothing on this machine may run in or check out.
	ErrBoxedFolder = errors.New("the task's work is that of a boxed task, which cannot run outside a container")

	// ErrHostFolder means a boxed task has a folder or saved work that was made
	// for a run on this machine, which a container cannot take over.
	ErrHostFolder = errors.New("the task's work is that of a run outside a container, which cannot move into one")

	errNoContainers = errors.New("this bench has nothing to run git in a container with")
)

// ContainerRunner runs git for a boxed task where the task's folder can reach
// nothing. sandbox.Builder is one.
type ContainerRunner interface {
	RunInFolder(ctx context.Context, run sandbox.FolderRun) error
	// Remove takes away every container and network of the task.
	Remove(ctx context.Context, taskID string) error
}

var _ ContainerRunner = (*sandbox.Builder)(nil)

// boxedRequest is what boxed_git.js is asked to do.
type boxedRequest struct {
	Op string `json:"op"`

	Repository string `json:"repository,omitempty"`
	Branch     string `json:"branch,omitempty"`
	Bundle     string `json:"bundle,omitempty"`
	Shallow    string `json:"shallow,omitempty"`
	Saved      string `json:"saved,omitempty"`

	// Known are commits a saved pack can leave out, and Pushed those of them
	// that the bench itself fetched from GitHub. Only their history counts as
	// pushed, whatever the clone says.
	Known        []string `json:"known,omitempty"`
	Pushed       []string `json:"pushed,omitempty"`
	PendingFiles []string `json:"pendingFiles,omitempty"`
}

// PrepareBoxed is Prepare for a task that runs in a container: the folder holds
// a clone of its own, with nothing of the bench's clone but the history of the
// default branch and the task's own saved work, or nothing for a task with no
// repository. The bench never runs git in that folder or reads a file of it,
// since the task can write all of it. The container that runs the task must
// mount the folder at sandbox.TaskMount.
//
// Nothing calls this yet. A runner that does must set Boxes, run the task with
// only the folder, and release the task's stack before Release or Shelve, which
// save the work of a chat's folder through Boxes.
func (g *GitWorkspaces) PrepareBoxed(ctx context.Context, task standards.TaskAssignedV1) (string, error) {
	taskID := task.Payload.TaskID
	if !taskFolderName.MatchString(taskID) {
		return "", fmt.Errorf("task id %q cannot name a folder", taskID)
	}
	if err := os.MkdirAll(g.Root, 0o700); err != nil {
		return "", fmt.Errorf("make the folder for task %s: %w", taskID, err)
	}

	held, found, err := g.entry(taskID)
	if err != nil {
		return "", err
	}
	var earlier *LedgerEntry
	if found {
		if !held.Boxed {
			return "", fmt.Errorf("task %s: %w", taskID, ErrHostFolder)
		}
		if held.isChat() && !held.Disposable && isFolder(held.Dir) {
			return held.Dir, nil
		}
		if g.inRoot(held.Dir) {
			if err := g.clearFolder(ctx, held); err != nil {
				return "", err
			}
			if held, _, err = g.entry(taskID); err != nil {
				return "", err
			}
		}
		if held.isChat() {
			earlier = &held
		}
	}
	dir := g.newBoxedDir(taskID)
	if task.Payload.Repository == nil || *task.Payload.Repository == "" {
		entry := continuedEntry(task, earlier, dir, "")
		entry.Boxed = true
		if err := g.ledger.Add(entry); err != nil {
			return "", err
		}
		if err := os.Mkdir(dir, 0o700); err != nil {
			return "", g.abandon(ctx, taskID, earlier != nil, fmt.Errorf("make the folder for task %s: %w", taskID, err))
		}
		return dir, nil
	}
	return g.boxedClone(ctx, task, earlier, *task.Payload.Repository, dir)
}

// newBoxedDir names a folder no boxed task has had. A container engine that
// shares folders through a virtual machine can still hold what was at a path
// that was removed and made again, and git in the container then fails on it.
// A task id holds no dot, so the name is no other task's.
func (g *GitWorkspaces) newBoxedDir(taskID string) string {
	return filepath.Join(g.Root, taskID+boxedMark+rand.Text())
}

func (g *GitWorkspaces) boxedClone(ctx context.Context, task standards.TaskAssignedV1, earlier *LedgerEntry, repository, dir string) (string, error) {
	taskID := task.Payload.TaskID
	if g.Boxes == nil {
		return "", errNoContainers
	}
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

	err := within(ctx, cmp.Or(g.ResumeLimit, defaultResumeLimit), func(ctx context.Context) error {
		request, err := g.bundleForBox(ctx, clone, repository, task, earlier, dir)
		if err != nil {
			return err
		}
		return g.runBoxed(ctx, request, sandbox.FolderRun{
			TaskID: taskID, ClaimID: task.Payload.ClaimID, Dir: dir, Output: io.Discard, MaxOutput: maxMakeOutput,
		})
	})
	if err == nil {
		err = g.ledger.SetDisposable(taskID, false)
	}
	if err != nil {
		return "", g.abandon(ctx, taskID, earlier != nil, err)
	}
	return dir, nil
}

// bundleForBox makes the new folder and writes in it what the clone inside is
// made from, holding the lock of the bench's clone. The entry stays disposable
// until that clone is made.
func (g *GitWorkspaces) bundleForBox(ctx context.Context, clone, repository string, task standards.TaskAssignedV1, earlier *LedgerEntry, dir string) (boxedRequest, error) {
	defer g.clones.lock(clone)()

	common, err := g.git(ctx, clone, "rev-parse", "--path-format=absolute", "--git-common-dir")
	if err != nil {
		return boxedRequest{}, err
	}
	if err := checkRulesInGitFolder(common); err != nil {
		return boxedRequest{}, err
	}
	if _, err := g.git(ctx, clone, "fetch", remoteName); err != nil {
		return boxedRequest{}, err
	}
	branch, err := g.defaultBranch(ctx, clone)
	if err != nil {
		return boxedRequest{}, err
	}
	remote := "refs/remotes/" + remoteName + "/" + branch
	start, err := g.git(ctx, clone, "rev-parse", "--verify", remote+"^{commit}")
	if err != nil {
		return boxedRequest{}, err
	}
	request := boxedRequest{Op: "make", Repository: repository, Branch: branch, Bundle: boxedBundle, Shallow: boxedShallow}
	refs := []string{remote}

	if task.Payload.Kind == chatKind {
		saved, tip, err := g.savedTip(ctx, clone, task.Payload.TaskID)
		if err != nil {
			return boxedRequest{}, err
		}
		if tip != "" {
			isEnvelope, err := g.isEnvelope(ctx, clone, saved)
			if err != nil {
				return boxedRequest{}, err
			}
			if !isEnvelope {
				return boxedRequest{}, fmt.Errorf("the branch %s: %w", savedBranch(task.Payload.TaskID), ErrHostFolder)
			}
			request.Saved = saved
			refs = append(refs, saved)
		}
	}

	entry := continuedEntry(task, earlier, dir, clone)
	entry.Boxed, entry.Repository, entry.Start = true, repository, start
	entry.Disposable = true
	entry.FromSaved = request.Saved != ""
	if err := g.ledger.Add(entry); err != nil {
		return boxedRequest{}, err
	}
	if err := os.Mkdir(dir, 0o700); err != nil {
		return boxedRequest{}, fmt.Errorf("make the folder for task %s: %w", task.Payload.TaskID, err)
	}
	if _, err := g.git(ctx, clone, append([]string{"bundle", "create", "--quiet", filepath.Join(dir, boxedBundle)}, refs...)...); err != nil {
		return boxedRequest{}, err
	}
	if shallow := filepath.Join(common, "shallow"); present(shallow) {
		if err := copyFile(shallow, filepath.Join(dir, boxedShallow)); err != nil {
			return boxedRequest{}, err
		}
	}
	return request, nil
}

// savedTip answers the ref of the task's saved branch and the commit it is at,
// which is empty when there is no such branch.
func (g *GitWorkspaces) savedTip(ctx context.Context, clone, taskID string) (ref, tip string, err error) {
	ref = branchRefs + savedBranch(taskID)
	listed, err := g.git(ctx, clone, "for-each-ref", "--format=%(refname) %(objectname)", ref)
	if err != nil {
		return "", "", err
	}
	name, tip, _ := strings.Cut(listed, " ")
	if name != ref {
		return ref, "", nil
	}
	return ref, tip, nil
}

// isEnvelope says whether commit is one the bench made to hold the work of a
// boxed task.
func (g *GitWorkspaces) isEnvelope(ctx context.Context, clone, commit string) (bool, error) {
	described, err := g.git(ctx, clone, "log", "-1", "--no-show-signature",
		"--format=%cn <%ce>%x00%(trailers:key="+envelopeTrailer+",valueonly)", commit, "--")
	if err != nil {
		return false, err
	}
	committer, trailer, _ := strings.Cut(described, "\x00")
	return committer == benchCommitter && strings.TrimSpace(trailer) != "", nil
}

// runBoxed asks boxed_git.js for request in a container over run.Dir.
func (g *GitWorkspaces) runBoxed(ctx context.Context, request boxedRequest, run sandbox.FolderRun) error {
	encoded, err := json.Marshal(request)
	if err != nil {
		return fmt.Errorf("encode the request: %w", err)
	}
	run.Name, run.Script, run.Args = request.Op, boxedGitScript, []string{string(encoded)}
	if err := g.Boxes.RunInFolder(ctx, run); err != nil {
		return fmt.Errorf("%s the clone in a container: %w", request.Op, err)
	}
	return nil
}

// clearBoxed is clearFolder for a boxed task's folder: a chat's work is saved
// first. On this machine the folder is only looked at to be a real folder,
// given back to the bench's account and removed, and what is inside it is
// opened up for the save by the container. Every container of the task is gone
// before any of that. The entry is disposable before anything is removed, so no
// run is resumed in a folder that is only half there.
func (g *GitWorkspaces) clearBoxed(ctx context.Context, entry LedgerEntry) error {
	if entry.hasStack() && g.Boxes != nil {
		if err := g.Boxes.Remove(ctx, entry.TaskID); err != nil {
			return err
		}
	}

	if entry.isChat() && entry.Clone != "" && !entry.Disposable && present(entry.Dir) {
		if !isFolder(entry.Dir) {
			return fmt.Errorf("save the work of task %s, so its folder is kept: %s is no longer a folder", entry.TaskID, entry.Dir)
		}
		openTopFolder(entry.Dir)
		err := within(ctx, cmp.Or(g.SaveLimit, defaultSaveLimit), func(ctx context.Context) error {
			return g.saveBoxed(ctx, entry)
		})
		if err != nil {
			return fmt.Errorf("save the work of task %s, so its folder is kept: %w", entry.TaskID, err)
		}
	}

	if err := g.ledger.SetDisposable(entry.TaskID, true); err != nil {
		return err
	}
	err := within(ctx, cmp.Or(g.RemoveLimit, defaultRemoveLimit), func(ctx context.Context) error {
		return removeTree(ctx, entry.Dir)
	})
	if err != nil {
		return fmt.Errorf("remove the folder %s for task %s: %w", entry.Dir, entry.TaskID, err)
	}
	return nil
}

// inBoxedFolder says whether path is a boxed task's folder or inside one,
// either as spelled or with its links followed, whether or not the ledger still
// holds the task. git must not run there, as it would read the settings the
// task wrote. Root is compared by identity, so another case or a link to it
// makes no difference. A path that cannot be followed counts as inside.
func (g *GitWorkspaces) inBoxedFolder(path string) bool {
	root, err := os.Stat(g.Root)
	if errors.Is(err, os.ErrNotExist) {
		return false
	}
	if err != nil {
		return true
	}
	followed, err := filepath.EvalSymlinks(path)
	if err != nil {
		return true
	}

	for _, spelled := range []string{filepath.Clean(path), followed} {
		for dir := spelled; dir != filepath.Dir(dir); dir = filepath.Dir(dir) {
			if !strings.Contains(strings.ToLower(filepath.Base(dir)), boxedMark) {
				continue
			}
			if info, err := os.Stat(filepath.Dir(dir)); err == nil && os.SameFile(info, root) {
				return true
			}
		}
	}
	return false
}

// isFolder says whether there is a folder at path, and not a link to one.
func isFolder(path string) bool {
	info, err := os.Lstat(path)
	return err == nil && info.IsDir()
}
