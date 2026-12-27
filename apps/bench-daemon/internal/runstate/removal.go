package runstate

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"math"
	"os"
	"path/filepath"
	"strings"
	"syscall"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
)

const (
	// asidePrefix starts the name of every folder set aside for deletion. No
	// task id starts with a dot, so none is taken for a run.
	asidePrefix = ".removed-"

	// batchNames is how many names of one folder are read at a time.
	batchNames = 512

	// maxVisitNames and maxVisits bound the work on one folder in one call, so
	// a process that keeps writing into it cannot keep the call going.
	maxVisitNames = 1 << 16
	maxVisits     = 10

	// maxFailures is how many failures one call describes.
	maxFailures = 5
)

// setAside renames the run's folder, or whatever a run put in its place, to a
// name DeleteRemoved finds. It stays in the same parent, because a folder can
// only be moved to another by whoever can write to it, and a run can take that
// away. A missing folder was set aside before.
func (s *Store) setAside(taskID string) error {
	runs, err := os.OpenRoot(s.Dir)
	if err == nil {
		err = runs.Rename(taskID, asidePrefix+rand.Text())
		_ = runs.Close()
	}
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return err
}

// DeleteRemoved deletes what Remove has set aside, and what an earlier call
// left, following no link. It holds no lock, so runs are opened and removed
// meanwhile. It returns ctx's error soon after ctx ends. What could not be
// deleted is described by the error, holds up nothing else, and is found again
// by the next call, of a later daemon too.
//
// A folder is emptied by moving each folder in it up beside the others set
// aside, so neither the paths, the open files nor the stack grow with depth.
func (s *Store) DeleteRemoved(ctx context.Context) error {
	runs, err := os.OpenRoot(s.Dir)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("open the folder of task runs: %w", err)
	}
	defer func() { _ = runs.Close() }()

	d := deletion{runs: runs}
	_, err = eachName(ctx, runs, math.MaxInt, func(name string) {
		if strings.HasPrefix(name, asidePrefix) {
			d.next = append(d.next, asideFolder{name: name})
		}
	})
	if err != nil {
		return fmt.Errorf("list the folders set aside: %w", err)
	}
	return d.run(ctx)
}

// deletion is one call's work on the folders set aside directly inside runs.
type deletion struct {
	runs *os.Root

	// next are the folders to delete, the last one first. again are those
	// something was left in, for when next is empty.
	next, again []asideFolder

	failed failures
}

type asideFolder struct {
	name   string
	visits int
}

func (d *deletion) run(ctx context.Context) error {
	for len(d.next)+len(d.again) > 0 {
		if err := ctx.Err(); err != nil {
			return err
		}
		if len(d.next) == 0 {
			d.next, d.again = d.again, nil
		}
		folder := d.next[len(d.next)-1]
		d.next = d.next[:len(d.next)-1]

		if err := d.visit(ctx, folder); err != nil {
			return err
		}
	}
	return d.failed.err()
}

// visit empties the folder and deletes it. One that something is left in is
// visited again for as long as that helps, up to maxVisits. Only ctx's error is
// returned.
func (d *deletion) visit(ctx context.Context, folder asideFolder) error {
	info, err := d.runs.Lstat(folder.name)
	if err == nil && !info.IsDir() {
		err = d.runs.Remove(folder.name)
	}
	if err != nil {
		d.failed.add(folder.name, err)
		return nil
	}
	if !info.IsDir() {
		return nil
	}

	var failed failures
	deleted, err := d.empty(ctx, folder.name, &failed)
	if ctxErr := ctx.Err(); ctxErr != nil {
		return ctxErr
	}
	removeErr := d.runs.Remove(folder.name)
	if removeErr == nil || errors.Is(removeErr, fs.ErrNotExist) {
		return nil
	}

	folder.visits++
	filled := errors.Is(removeErr, fs.ErrExist)
	helped := deleted > 0 || (err == nil && failed.count == 0)
	switch {
	case filled && helped && folder.visits < maxVisits:
		d.again = append(d.again, folder)
	case err != nil:
		d.failed.add(folder.name, err)
	case failed.count > 0:
		d.failed.join(failed)
	default:
		d.failed.add(folder.name, removeErr)
	}
	return nil
}

// empty deletes what is in the folder, moving the folders in it that hold
// something up beside it, and answers how many entries are gone from it.
func (d *deletion) empty(ctx context.Context, name string, failed *failures) (deleted int, err error) {
	_ = d.runs.Chmod(name, folderMode)
	folder, err := files.OpenFolder(d.runs, name)
	if err != nil {
		return 0, err
	}
	defer func() { _ = folder.Close() }()

	seen, err := eachName(ctx, folder, maxVisitNames, func(entry string) {
		if err := d.deleteEntry(folder, name, entry); err != nil {
			failed.add(filepath.Join(name, entry), err)
		}
	})
	return seen - failed.count, err
}

// deleteEntry deletes one entry of the folder called name, or moves it up when
// it is a folder that holds something. Its owner is given access first, which
// moving a folder to another parent needs.
func (d *deletion) deleteEntry(folder *os.Root, name, entry string) error {
	removeErr := folder.Remove(entry)
	if removeErr == nil || errors.Is(removeErr, fs.ErrNotExist) {
		return nil
	}
	info, err := folder.Lstat(entry)
	if err != nil || !info.IsDir() {
		return removeErr
	}

	_ = folder.Chmod(entry, folderMode)
	aside := asidePrefix + rand.Text()
	if err := d.runs.Rename(filepath.Join(name, entry), aside); err != nil {
		return err
	}
	d.next = append(d.next, asideFolder{name: aside})
	return nil
}

// eachName calls visit with the names in the folder, read in batches, until ctx
// ends or a batch reaches limit, and answers how many there were.
func eachName(ctx context.Context, folder *os.Root, limit int, visit func(name string)) (seen int, err error) {
	listing, err := folder.Open(".")
	if err != nil {
		return 0, err
	}
	defer func() { _ = listing.Close() }()

	for seen < limit {
		names, err := listing.Readdirnames(batchNames)
		for _, name := range names {
			if err := ctx.Err(); err != nil {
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
	return seen, nil
}

// failures are what could not be deleted: the first few, and how many.
type failures struct {
	first []error
	count int
}

// add records why path could not be deleted, unless it is gone. A run chose the
// names in path, so they are quoted, and left out of the reason.
func (f *failures) add(path string, err error) {
	if errors.Is(err, fs.ErrNotExist) {
		return
	}
	if errno, ok := errors.AsType[syscall.Errno](err); ok {
		err = errno
	}
	f.join(failures{first: []error{fmt.Errorf("delete %q: %w", path, err)}, count: 1})
}

func (f *failures) join(other failures) {
	f.count += other.count
	f.first = append(f.first, other.first[:min(len(other.first), maxFailures-len(f.first))]...)
}

func (f *failures) err() error {
	described := errors.Join(f.first...)
	if more := f.count - len(f.first); more > 0 {
		return fmt.Errorf("%w\nand %d more", described, more)
	}
	return described
}
