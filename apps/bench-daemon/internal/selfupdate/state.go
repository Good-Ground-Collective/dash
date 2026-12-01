package selfupdate

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"time"
)

// Outcome is how an update check ended.
type Outcome string

// The ways a check ends.
const (
	OutcomeCurrent   Outcome = "current"
	OutcomeAvailable Outcome = "available"
	OutcomeUpdated   Outcome = "updated"
	OutcomeFailed    Outcome = "failed"
)

// Check is what the last update check found, kept for `status`.
type Check struct {
	At      time.Time `json:"at"`
	Outcome Outcome   `json:"outcome"`
	Latest  string    `json:"latest,omitempty"`
	Error   string    `json:"error,omitempty"`
}

// LastCheck reads the last recorded check. The second result is false when no
// check has been recorded.
func LastCheck(path string) (Check, bool, error) {
	content, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return Check{}, false, nil
	}
	if err != nil {
		return Check{}, false, fmt.Errorf("read the last update check: %w", err)
	}

	var check Check
	if err := json.Unmarshal(content, &check); err != nil {
		return Check{}, false, fmt.Errorf("parse the last update check: %w", err)
	}
	return check, true, nil
}

func saveCheck(path string, check Check) error {
	content, err := json.Marshal(check)
	if err != nil {
		return fmt.Errorf("encode the update check: %w", err)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return fmt.Errorf("create the state directory: %w", err)
	}
	return replaceFile(path, content, 0o600, os.Rename)
}

// replaceFile writes content to a temporary file beside path and renames it
// over path, so a reader or a crash sees the old file or the new one whole.
func replaceFile(path string, content []byte, mode os.FileMode, rename func(oldPath, newPath string) error) error {
	temp, err := os.CreateTemp(filepath.Dir(path), filepath.Base(path)+".tmp-*")
	if err != nil {
		return fmt.Errorf("create a temporary file beside %s: %w", path, err)
	}
	defer func() { _ = os.Remove(temp.Name()) }()

	if _, err := temp.Write(content); err != nil {
		_ = temp.Close()
		return fmt.Errorf("write %s: %w", temp.Name(), err)
	}
	if err := temp.Chmod(mode); err != nil {
		_ = temp.Close()
		return fmt.Errorf("set permissions on %s: %w", temp.Name(), err)
	}
	if err := temp.Sync(); err != nil {
		_ = temp.Close()
		return fmt.Errorf("sync %s: %w", temp.Name(), err)
	}
	if err := temp.Close(); err != nil {
		return fmt.Errorf("close %s: %w", temp.Name(), err)
	}
	if err := rename(temp.Name(), path); err != nil {
		return fmt.Errorf("replace %s: %w", path, err)
	}
	return nil
}
