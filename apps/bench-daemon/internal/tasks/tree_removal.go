package tasks

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"syscall"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
)

const (
	// removalAsidePrefix starts the name a folder deep in a tree is moved to,
	// at the top of the tree, before it is emptied. The rest of the name is
	// random, so the task cannot have taken it.
	removalAsidePrefix = ".dash-removing-"
	// removalBatch is how many names of one folder are read at a time.
	removalBatch = 512
)

// openTopFolder gives the bench's account access to the folder at path, a
// folder a task wrote and nothing runs in any more, and changes nothing inside
// it. A container cannot do this for the folder it mounts on every engine.
func openTopFolder(path string) {
	parent, err := os.OpenRoot(filepath.Dir(path))
	if err != nil {
		return
	}
	defer func() { _ = parent.Close() }()
	_ = parent.Chmod(filepath.Base(path), runFolderMode)
}

// removeTree removes what is at path, a folder a task wrote and nothing runs in
// any more, until ctx ends. What was removed by then stays removed, and another
// call carries on.
//
// Every name is used relative to an opened folder, and a link is removed and
// not followed. A folder deep in the tree is moved up to the top before it is
// emptied, so neither the paths nor the open files grow with depth.
func removeTree(ctx context.Context, path string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	parent, err := os.OpenRoot(filepath.Dir(path))
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	defer func() { _ = parent.Close() }()

	name := filepath.Base(path)
	info, err := parent.Lstat(name)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if info.IsDir() {
		if err := emptyTree(ctx, parent, name); err != nil {
			return err
		}
	}
	return parent.Remove(name)
}

// emptyTree removes everything in the folder called name in parent. It goes
// over the folder until nothing is left in it, as folders are moved into it
// while it is read, and gives up when a whole pass removes and moves nothing.
func emptyTree(ctx context.Context, parent *os.Root, name string) error {
	_ = parent.Chmod(name, runFolderMode)
	top, err := files.OpenFolder(parent, name)
	if err != nil {
		return err
	}
	defer func() { _ = top.Close() }()

	removal := treeRemoval{ctx: ctx, top: top}
	for {
		removal.changed, removal.failure = 0, nil
		seen, err := removal.eachName(top, removal.removeFromTop)
		switch {
		case err != nil:
			return err
		case seen == 0:
			return nil
		case removal.changed == 0:
			return removal.failure
		}
	}
}

// treeRemoval is one pass over the tree whose top folder is top.
type treeRemoval struct {
	ctx context.Context
	top *os.Root

	// changed counts what the pass removed or moved up, and failure is the
	// first thing it could not.
	changed int
	failure error
}

// removeFromTop removes an entry of the top folder, moving the folders directly
// inside it that hold something up beside it.
func (r *treeRemoval) removeFromTop(name string) {
	if r.removed(r.top, name) {
		return
	}
	folder, ok := r.openInside(r.top, name)
	if !ok {
		return
	}
	defer func() { _ = folder.Close() }()

	if _, err := r.eachName(folder, func(inside string) { r.removeOrMoveUp(folder, name, inside) }); err != nil {
		r.fail(name, err)
		return
	}
	r.removed(r.top, name)
}

// removeOrMoveUp removes the entry called inside of folder, which is called
// name in the top folder, or moves it to the top when it is a folder that holds
// something. Its owner is given access first, which moving a folder to another
// parent needs.
func (r *treeRemoval) removeOrMoveUp(folder *os.Root, name, inside string) {
	if r.removed(folder, inside) {
		return
	}
	info, err := folder.Lstat(inside)
	if err != nil || !info.IsDir() {
		return
	}
	_ = folder.Chmod(inside, runFolderMode)
	if err := r.top.Rename(filepath.Join(name, inside), removalAsidePrefix+rand.Text()); err != nil {
		r.fail(inside, err)
		return
	}
	r.changed++
}

// removed removes the file, link or empty folder called name in folder, and
// says whether it is gone.
func (r *treeRemoval) removed(folder *os.Root, name string) bool {
	err := folder.Remove(name)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		r.fail(name, err)
		return false
	}
	r.changed++
	return true
}

// openInside opens the folder called name in folder, giving its owner access
// first. It answers false for anything else.
func (r *treeRemoval) openInside(folder *os.Root, name string) (*os.Root, bool) {
	info, err := folder.Lstat(name)
	if err != nil || !info.IsDir() {
		return nil, false
	}
	_ = folder.Chmod(name, runFolderMode)
	inside, err := files.OpenFolder(folder, name)
	if err != nil {
		r.fail(name, err)
		return nil, false
	}
	return inside, true
}

// fail keeps the first failure of the pass. A task chose the name, so it is
// quoted, and left out of the reason.
func (r *treeRemoval) fail(name string, err error) {
	if r.failure != nil {
		return
	}
	if errno, ok := errors.AsType[syscall.Errno](err); ok {
		err = errno
	}
	r.failure = fmt.Errorf("delete %q: %w", name, err)
}

// eachName calls visit with the names in folder, read in batches, until the
// context ends, and answers how many there were.
func (r *treeRemoval) eachName(folder *os.Root, visit func(name string)) (seen int, err error) {
	listing, err := folder.Open(".")
	if err != nil {
		return 0, err
	}
	defer func() { _ = listing.Close() }()

	for {
		names, err := listing.Readdirnames(removalBatch)
		for _, name := range names {
			if err := r.ctx.Err(); err != nil {
				return seen, err
			}
			visit(name)
			seen++
		}
		if errors.Is(err, io.EOF) {
			return seen, nil
		}
		if err != nil {
			return seen, err
		}
	}
}
