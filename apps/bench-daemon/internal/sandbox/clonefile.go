package sandbox

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"
	"syscall"
)

const gitFolder = ".git"

var errNotReadable = errors.New("it is not a plain file of the repository")

// clone reads files of a task's folder, never through a link and never out of
// it or out of its .git.
type clone struct {
	root *os.Root
	// git is the clone's .git, or nil when it has none.
	git fs.FileInfo
}

func openClone(dir string) (*clone, error) {
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, fmt.Errorf("open the task's folder: %w", err)
	}
	git, err := root.Lstat(gitFolder)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, errors.Join(fmt.Errorf("look at the task's folder: %w", err), root.Close())
	}
	return &clone{root: root, git: git}, nil
}

func (c *clone) close() { _ = c.root.Close() }

// read answers the regular file at name, a slash path inside the clone, of at
// most limit bytes. A file that is not there is fs.ErrNotExist.
func (c *clone) read(name string, limit int64) ([]byte, error) {
	file, info, err := c.open(name)
	if err != nil {
		return nil, err
	}
	defer func() { _ = file.Close() }()
	if info.Size() > limit {
		return nil, fmt.Errorf("it is larger than %d bytes", limit)
	}

	content, err := io.ReadAll(io.LimitReader(file, limit+1))
	if err != nil {
		return nil, fmt.Errorf("read it: %w", err)
	}
	if int64(len(content)) > limit {
		return nil, fmt.Errorf("it is larger than %d bytes", limit)
	}
	return content, nil
}

// open opens the regular file at name. It is opened without blocking and looked
// at again once open, so that neither a pipe nor a link put there meanwhile is
// read.
func (c *clone) open(name string) (*os.File, fs.FileInfo, error) {
	name = path.Clean(name)
	if !filepath.IsLocal(name) {
		return nil, nil, errNotReadable
	}

	var walked string
	var found fs.FileInfo
	for part := range strings.SplitSeq(name, "/") {
		walked = path.Join(walked, part)
		info, err := c.root.Lstat(walked)
		if errors.Is(err, syscall.ENOTDIR) {
			return nil, nil, fs.ErrNotExist
		}
		if err != nil {
			return nil, nil, err
		}
		if info.Mode()&fs.ModeSymlink != 0 || strings.EqualFold(part, gitFolder) || (c.git != nil && os.SameFile(info, c.git)) {
			return nil, nil, errNotReadable
		}
		found = info
	}
	if found == nil || !found.Mode().IsRegular() {
		return nil, nil, errNotReadable
	}
	return c.openRegular(name, found)
}

func (c *clone) openRegular(name string, found fs.FileInfo) (*os.File, fs.FileInfo, error) {
	file, err := c.root.OpenFile(name, os.O_RDONLY|syscall.O_NONBLOCK, 0)
	if err != nil {
		return nil, nil, err
	}
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() || !os.SameFile(info, found) {
		return nil, nil, errors.Join(errNotReadable, err, file.Close())
	}
	return file, info, nil
}
