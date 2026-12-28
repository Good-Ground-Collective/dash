package tasks

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"syscall"
)

// checkRulesInFolder fails when a file that git reads its rules from, a
// .gitignore or .gitattributes, is one git could wait on for ever. It looks at
// every one below dir, ignored folders included, but follows no link to a
// folder and stays out of git folders. The case of a name does not count, as it
// does not on every disk. A folder that cannot be read is passed over, as git
// cannot read it either, but not one whose path is too long to look at, as git
// reaches it by a shorter one.
func checkRulesInFolder(ctx context.Context, dir string) error {
	return filepath.WalkDir(dir, func(path string, entry fs.DirEntry, err error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if errors.Is(err, syscall.ENAMETOOLONG) {
			return err
		}
		if err != nil {
			return nil
		}
		name := entry.Name()
		if entry.IsDir() && name == ".git" {
			return filepath.SkipDir
		}
		if strings.EqualFold(name, ".gitignore") || strings.EqualFold(name, ".gitattributes") {
			return checkCannotBlock(path)
		}
		return nil
	})
}

// checkRulesInGitFolder is checkRulesInFolder for the rules a repository keeps
// in its git folder, common.
func checkRulesInGitFolder(common string) error {
	return errors.Join(
		checkCannotBlock(filepath.Join(common, "info", "exclude")),
		checkCannotBlock(filepath.Join(common, "info", "attributes")),
	)
}

// checkCannotBlock fails when reading path could wait for ever: it is, or is a
// link to, a named pipe, a socket or a device other than the null device. A
// path with nothing there cannot block.
func checkCannotBlock(path string) error {
	info, err := os.Stat(path)
	if errors.Is(err, syscall.ENAMETOOLONG) {
		return err
	}
	if err != nil || info.Mode().IsRegular() || info.IsDir() {
		return nil
	}
	if null, err := os.Stat(os.DevNull); err == nil && os.SameFile(info, null) {
		return nil
	}
	return fmt.Errorf("git could wait for ever on %s, which is no regular file", path)
}

// readRegularFile is os.ReadFile for a file a task may have replaced: it fails
// on anything but a regular file, and does not wait to open a named pipe.
func readRegularFile(path string) ([]byte, error) {
	file, err := os.OpenFile(path, os.O_RDONLY|syscall.O_NONBLOCK, 0)
	if err != nil {
		return nil, err
	}
	defer func() { _ = file.Close() }()

	info, err := file.Stat()
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, fmt.Errorf("%s is no regular file", path)
	}
	return io.ReadAll(file)
}
