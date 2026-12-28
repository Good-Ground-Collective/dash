package files

import (
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
)

const (
	// MaxFileBytes is the largest file ReadFile takes from a confined folder,
	// well over an envelope or an artifact's content.
	MaxFileBytes = 4 << 20

	// maxEntries bounds how much of one folder is listed.
	maxEntries = 100_000
)

var (
	// ErrOutside means a path is not inside the confined folder.
	ErrOutside = errors.New("outside the confined folder")

	// ErrNotFolder means a link or a file is where a folder should be.
	ErrNotFolder = errors.New("not a folder")

	// ErrNotRegular means something other than a regular file was to be read.
	ErrNotRegular = errors.New("not a regular file")

	// ErrLinked means a link is where an outbox, or what leads to it or lies in
	// it, should be.
	ErrLinked = errors.New("reached through a link")

	// ErrTooLarge means a file or folder is too large to be read.
	ErrTooLarge = errors.New("too large to read")
)

// Confined is one folder whose content is not trusted. No operation follows a
// link out of it, and no read of an outbox folder, or of what is in one, follows
// any link at all. Opens of anything but a regular file fail without waiting,
// and reads are bounded. The folder itself is never made again once removed.
type Confined struct {
	root *os.Root
	base string
}

// OpenConfined opens the folder at dir, which the caller closes. A link in its
// place is refused with ErrNotFolder, wherever it leads. The folders above dir
// are trusted.
func OpenConfined(dir string) (*Confined, error) {
	parent, err := os.OpenRoot(filepath.Dir(dir))
	if err != nil {
		return nil, fmt.Errorf("open the folder: %w", err)
	}
	defer func() { _ = parent.Close() }()

	root, err := OpenFolder(parent, filepath.Base(dir))
	if err != nil {
		return nil, fmt.Errorf("open the folder: %w", err)
	}
	return &Confined{root: root, base: dir}, nil
}

// OpenFolder opens the folder called name directly inside parent, refusing
// anything else there with ErrNotFolder. What was opened is compared with what
// was seen at name, so a link swapped in between is refused too. The path is
// opened as "name/." because that fails at once on a FIFO.
func OpenFolder(parent *os.Root, name string) (*os.Root, error) {
	seen, err := parent.Lstat(name)
	if err != nil {
		return nil, err
	}
	if !seen.IsDir() {
		return nil, &fs.PathError{Op: "open", Path: name, Err: ErrNotFolder}
	}

	folder, err := parent.OpenRoot(name + "/.")
	if err != nil {
		return nil, err
	}
	opened, err := folder.Stat(".")
	if err == nil && !os.SameFile(seen, opened) {
		err = &fs.PathError{Op: "open", Path: name, Err: ErrNotFolder}
	}
	if err != nil {
		_ = folder.Close()
		return nil, err
	}
	return folder, nil
}

// OpenSubfolder opens a folder inside as a Confined of its own, which the
// caller closes. Each part of the way is opened with OpenFolder, so a link is
// refused even when it stays inside, and one put there afterwards changes
// nothing.
func (c *Confined) OpenSubfolder(name string) (*Confined, error) {
	relative, err := c.inside(name)
	if err != nil {
		return nil, err
	}

	reached := c.root
	for part := range strings.SplitSeq(relative, string(filepath.Separator)) {
		next, err := OpenFolder(reached, part)
		if reached != c.root {
			_ = reached.Close()
		}
		if err != nil {
			return nil, err
		}
		reached = next
	}
	return &Confined{root: reached, base: filepath.Join(c.base, relative)}, nil
}

// Close lets go of the folder.
func (c *Confined) Close() error { return c.root.Close() }

func (c *Confined) inside(name string) (string, error) {
	relative, err := filepath.Rel(c.base, name)
	if err != nil || !filepath.IsLocal(relative) {
		return "", &fs.PathError{Op: "open", Path: name, Err: ErrOutside}
	}
	return relative, nil
}

// ReadDir lists the folder, sorted by name.
func (c *Confined) ReadDir(name string) ([]fs.DirEntry, error) {
	relative, err := c.inside(name)
	if err != nil {
		return nil, err
	}
	folder, err := c.openFolder(relative)
	if err != nil {
		return nil, err
	}
	defer func() { _ = folder.Close() }()

	info, err := folder.Stat()
	if err != nil {
		return nil, err
	}
	if !info.IsDir() {
		return nil, &fs.PathError{Op: "readdir", Path: name, Err: syscall.ENOTDIR}
	}
	entries, err := folder.ReadDir(maxEntries + 1)
	if err != nil && !errors.Is(err, io.EOF) {
		return nil, err
	}
	if len(entries) > maxEntries {
		return nil, &fs.PathError{Op: "readdir", Path: name, Err: ErrTooLarge}
	}
	slices.SortFunc(entries, func(a, b fs.DirEntry) int { return strings.Compare(a.Name(), b.Name()) })
	return entries, nil
}

// Open opens a regular file for reading.
func (c *Confined) Open(name string) (File, error) {
	file, err := c.openRegular(name)
	if err != nil {
		return nil, err
	}
	return file, nil
}

func (c *Confined) openRegular(name string) (*os.File, error) {
	relative, err := c.inside(name)
	if err != nil {
		return nil, err
	}
	file, err := c.openFile(relative)
	if err != nil {
		return nil, err
	}
	info, err := file.Stat()
	if err == nil && !info.Mode().IsRegular() {
		err = &fs.PathError{Op: "open", Path: name, Err: ErrNotRegular}
	}
	if err != nil {
		_ = file.Close()
		return nil, err
	}
	return file, nil
}

// ReadFile reads a regular file of at most MaxFileBytes.
func (c *Confined) ReadFile(name string) ([]byte, error) {
	file, err := c.openRegular(name)
	if err != nil {
		return nil, err
	}
	defer func() { _ = file.Close() }()

	content, err := io.ReadAll(io.LimitReader(file, MaxFileBytes+1))
	if err != nil {
		return nil, err
	}
	if len(content) > MaxFileBytes {
		return nil, &fs.PathError{Op: "read", Path: name, Err: ErrTooLarge}
	}
	return content, nil
}

// Stat describes what is at name, following links that stay inside, except to
// an outbox or what is in one.
func (c *Confined) Stat(name string) (fs.FileInfo, error) {
	relative, err := c.inside(name)
	if err != nil {
		return nil, err
	}
	if !inOutbox(relative) {
		return c.root.Stat(relative)
	}
	parent, err := c.unlinkedFolder(filepath.Dir(relative))
	if err != nil {
		return nil, err
	}
	defer func() { _ = parent.Close() }()
	return unlinkedEntry(parent, filepath.Base(relative))
}

// CheckFolder answers nil when name is a folder and so is everything above it
// up to the confined folder. A link or a file on the way is ErrNotFolder, even
// one that stays inside, and a missing folder is fs.ErrNotExist.
func (c *Confined) CheckFolder(name string) error {
	relative, err := c.inside(name)
	if err != nil {
		return err
	}
	reached := ""
	for part := range strings.SplitSeq(relative, string(filepath.Separator)) {
		reached = filepath.Join(reached, part)
		info, err := c.root.Lstat(reached)
		if err != nil {
			return err
		}
		if !info.IsDir() {
			return &fs.PathError{Op: "stat", Path: filepath.Join(c.base, reached), Err: ErrNotFolder}
		}
	}
	return nil
}

// Remove deletes the file, link or empty folder.
func (c *Confined) Remove(name string) error {
	relative, err := c.inside(name)
	if err != nil {
		return err
	}
	return c.root.Remove(relative)
}

// Rename moves a file over another.
func (c *Confined) Rename(from, to string) error {
	source, err := c.inside(from)
	if err != nil {
		return err
	}
	target, err := c.inside(to)
	if err != nil {
		return err
	}
	return c.root.Rename(source, target)
}

// MkdirAll makes the folder and those above it, inside the confined folder.
func (c *Confined) MkdirAll(name string, perm fs.FileMode) error {
	relative, err := c.inside(name)
	if err != nil {
		return err
	}
	return c.root.MkdirAll(relative, perm)
}

// Write replaces the file atomically, building it under a random dot-name
// created exclusively, so nothing planted there is written through.
func (c *Confined) Write(name string, content []byte, perm fs.FileMode) error {
	if err := c.MkdirAll(filepath.Dir(name), 0o700); err != nil {
		return fmt.Errorf("create %s: %w", filepath.Dir(name), err)
	}
	temporary := filepath.Join(filepath.Dir(name), "."+filepath.Base(name)+"."+rand.Text()+".tmp")
	relative, err := c.inside(temporary)
	if err != nil {
		return err
	}
	file, err := c.root.OpenFile(relative, os.O_WRONLY|os.O_CREATE|os.O_EXCL, perm)
	if err != nil {
		return fmt.Errorf("write %s: %w", name, err)
	}
	_, writeErr := file.Write(content)
	err = errors.Join(writeErr, file.Chmod(perm), file.Close())
	if err == nil {
		err = c.Rename(temporary, name)
	}
	if err != nil {
		_ = c.root.Remove(relative)
		return fmt.Errorf("save %s: %w", name, err)
	}
	return nil
}

// Create makes an empty file that was not there.
func (c *Confined) Create(name string, perm fs.FileMode) error {
	relative, err := c.inside(name)
	if err != nil {
		return err
	}
	file, err := c.root.OpenFile(relative, os.O_WRONLY|os.O_CREATE|os.O_EXCL, perm)
	if err != nil {
		return err
	}
	return file.Close()
}
