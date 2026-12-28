// Package files is how the daemon reads and writes a state folder: its own, or
// one a task run can write to, where nothing found may lead outside the folder
// or stall the daemon.
package files

import (
	"io"
	"io/fs"
	"os"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
)

// File is an open file read in parts.
type File interface {
	io.ReaderAt
	io.Closer
	Stat() (fs.FileInfo, error)
}

// FS is the file operations on a state folder. Every path is absolute.
type FS interface {
	ReadDir(name string) ([]fs.DirEntry, error)
	ReadFile(name string) ([]byte, error)
	Open(name string) (File, error)
	Stat(name string) (fs.FileInfo, error)
	Remove(name string) error
	Rename(from, to string) error
	MkdirAll(name string, perm fs.FileMode) error
	// Write replaces the file so a reader never sees half of it, making its
	// folder if needed.
	Write(name string, content []byte, perm fs.FileMode) error
	// Create makes an empty file, failing with fs.ErrExist when one is there.
	Create(name string, perm fs.FileMode) error
}

// Or answers f, or Host when f is nil.
func Or(f FS) FS {
	if f == nil {
		return Host{}
	}
	return f
}

// Host is the daemon's own view of the machine, for folders only the bench's
// account and its trusted sessions write to.
type Host struct{}

// ReadDir lists the folder, sorted by name.
func (Host) ReadDir(name string) ([]fs.DirEntry, error) { return os.ReadDir(name) }

// ReadFile reads the whole file.
func (Host) ReadFile(name string) ([]byte, error) { return os.ReadFile(name) }

// Open opens the file for reading.
func (Host) Open(name string) (File, error) {
	file, err := os.Open(name)
	if err != nil {
		return nil, err
	}
	return file, nil
}

// Stat describes what is at name, following links.
func (Host) Stat(name string) (fs.FileInfo, error) { return os.Stat(name) }

// Remove deletes the file or empty folder.
func (Host) Remove(name string) error { return os.Remove(name) }

// Rename moves a file over another.
func (Host) Rename(from, to string) error { return os.Rename(from, to) }

// MkdirAll makes the folder and those above it.
func (Host) MkdirAll(name string, perm fs.FileMode) error { return os.MkdirAll(name, perm) }

// Write replaces the file atomically.
func (Host) Write(name string, content []byte, perm fs.FileMode) error {
	return atomicfile.Write(name, content, perm)
}

// Create makes an empty file that was not there.
func (Host) Create(name string, perm fs.FileMode) error {
	file, err := os.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, perm)
	if err != nil {
		return err
	}
	return file.Close()
}
