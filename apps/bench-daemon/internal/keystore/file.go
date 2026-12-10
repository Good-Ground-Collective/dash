package keystore

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
)

const (
	keyDirectoryMode = 0o700
	keyFileMode      = 0o600
	probeValue       = "probe"
)

// File keeps the key in one plain file at Path, readable only by the user the
// daemon runs as. A headless macOS bench uses it because a LaunchDaemon cannot
// reach the login keychain. The file is mode 0600 in a 0700 directory, and is
// written whole or not at all.
type File struct {
	Path string
}

// Exists says whether the key file is present, without reading it.
func (f File) Exists() bool {
	_, err := os.Stat(f.Path)
	return err == nil
}

// Location describes where the key is, for status and pairing messages.
func (f File) Location() string {
	return "in " + f.Path + ", a file only this user can read"
}

// SaveProbe writes a throwaway test file beside the key file, which proves the
// directory can be written.
func (f File) SaveProbe(_ context.Context) error {
	if err := f.write(f.probePath(), probeValue); err != nil {
		return fmt.Errorf("write the key file's test file: %w", err)
	}
	return nil
}

// DeleteProbe removes the test file SaveProbe wrote.
func (f File) DeleteProbe(_ context.Context) error {
	err := os.Remove(f.probePath())
	if err == nil || errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return fmt.Errorf("delete the key file's test file: %w", err)
}

// Key reads the key, or returns keychain.ErrNoKey when the bench is not paired.
func (f File) Key(_ context.Context) (string, error) {
	content, err := os.ReadFile(f.Path)
	if errors.Is(err, os.ErrNotExist) {
		return "", keychain.ErrNoKey
	}
	if err != nil {
		return "", fmt.Errorf("read the bench key file: %w", err)
	}

	key := strings.TrimSpace(string(content))
	if key == "" {
		return "", fmt.Errorf("the bench key file %s is empty; run `bench-daemon pair` again", f.Path)
	}
	return key, nil
}

// SaveKey writes the key to the file, replacing any key there.
func (f File) SaveKey(_ context.Context, key string) error {
	if err := f.write(f.Path, key); err != nil {
		return fmt.Errorf("save the bench key to its file: %w", err)
	}
	return nil
}

// DeleteKey removes the key file, or returns keychain.ErrNoKey when there was
// none.
func (f File) DeleteKey(_ context.Context) error {
	err := os.Remove(f.Path)
	if errors.Is(err, os.ErrNotExist) {
		return keychain.ErrNoKey
	}
	if err != nil {
		return fmt.Errorf("delete the bench key file: %w", err)
	}
	return nil
}

func (f File) probePath() string { return f.Path + ".probe" }

func (f File) write(path, value string) error {
	if err := os.MkdirAll(filepath.Dir(path), keyDirectoryMode); err != nil {
		return err
	}
	if err := os.Chmod(filepath.Dir(path), keyDirectoryMode); err != nil {
		return fmt.Errorf("restrict the key directory to its owner: %w", err)
	}
	return atomicfile.Write(path, []byte(value), keyFileMode)
}
