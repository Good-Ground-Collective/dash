package files

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
)

// outboxFolder is the name of the folder a run leaves what is to be sent in.
// A link in place of it, of anything above it or of anything in it would have
// one session's files sent as another's.
const outboxFolder = "outbox"

func inOutbox(relative string) bool {
	return slices.Contains(strings.Split(relative, string(filepath.Separator)), outboxFolder)
}

func (c *Confined) openFolder(relative string) (*os.File, error) {
	if !inOutbox(relative) {
		return c.root.OpenFile(relative, os.O_RDONLY|syscall.O_NONBLOCK, 0)
	}
	folder, err := c.unlinkedFolder(relative)
	if err != nil {
		return nil, err
	}
	defer func() { _ = folder.Close() }()
	return folder.Open(".")
}

// openFile opens what is at relative. In an outbox, what was opened is compared
// with what was seen there, so a link swapped in between is refused too.
func (c *Confined) openFile(relative string) (*os.File, error) {
	const flags = os.O_RDONLY | syscall.O_NONBLOCK
	if !inOutbox(relative) {
		return c.root.OpenFile(relative, flags, 0)
	}
	parent, err := c.unlinkedFolder(filepath.Dir(relative))
	if err != nil {
		return nil, err
	}
	defer func() { _ = parent.Close() }()

	name := filepath.Base(relative)
	seen, err := unlinkedEntry(parent, name)
	if err != nil {
		return nil, err
	}
	file, err := parent.OpenFile(name, flags, 0)
	if err != nil {
		return nil, err
	}
	opened, err := file.Stat()
	if err == nil && !os.SameFile(seen, opened) {
		err = &fs.PathError{Op: "open", Path: name, Err: ErrLinked}
	}
	if err != nil {
		_ = file.Close()
		return nil, err
	}
	return file, nil
}

// unlinkedFolder opens the folder at relative one folder at a time, following
// no link. The caller closes it.
func (c *Confined) unlinkedFolder(relative string) (*os.Root, error) {
	folder, err := c.root.OpenRoot(".")
	if err != nil || relative == "." {
		return folder, err
	}
	for part := range strings.SplitSeq(relative, string(filepath.Separator)) {
		next, err := openUnlinked(folder, part)
		_ = folder.Close()
		if err != nil {
			return nil, err
		}
		folder = next
	}
	return folder, nil
}

func openUnlinked(parent *os.Root, name string) (*os.Root, error) {
	seen, err := unlinkedEntry(parent, name)
	if err != nil {
		return nil, err
	}
	if !seen.IsDir() {
		return nil, &fs.PathError{Op: "open", Path: name, Err: syscall.ENOTDIR}
	}
	folder, err := OpenFolder(parent, name)
	if errors.Is(err, ErrNotFolder) {
		return nil, &fs.PathError{Op: "open", Path: name, Err: ErrLinked}
	}
	return folder, err
}

// unlinkedEntry describes what is at name, which must not be a link.
func unlinkedEntry(parent *os.Root, name string) (fs.FileInfo, error) {
	info, err := parent.Lstat(name)
	if err == nil && info.Mode()&fs.ModeSymlink != 0 {
		return nil, &fs.PathError{Op: "open", Path: name, Err: ErrLinked}
	}
	return info, err
}
