// Package settings holds the small config file the daemon keeps in the user's
// config directory: where Dash is and which bench this is. It never holds a secret.
package settings

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
)

// ErrNotConfigured means no config file exists yet, so the bench has never paired.
var ErrNotConfigured = errors.New("the bench has no config file")

// Settings is what the config file holds.
type Settings struct {
	APIURL  string `json:"apiUrl"`
	BenchID string `json:"benchId"`

	// AutoUpdate is false when the person turned automatic updates off. Absent
	// means on. It is not part of pairing, so pair keeps it when it saves.
	AutoUpdate *bool `json:"autoUpdate,omitempty"`

	// SandboxCaps are the person's caps on task containers, which pair keeps.
	SandboxCaps

	// SandboxDisk are the person's limits on what tasks leave on disk, which
	// pair keeps.
	SandboxDisk
}

// SandboxDisk are how much of the disk what tasks leave behind for later ones
// may take. An absent field takes the daemon's default.
type SandboxDisk struct {
	SandboxImageCapBytes *int64 `json:"sandboxImageCapBytes,omitempty"`
	SandboxStoreCapBytes *int64 `json:"sandboxStoreCapBytes,omitempty"`
}

// SandboxCaps are what every task container may use at most. An absent field
// takes the daemon's default.
type SandboxCaps struct {
	SandboxCPUs        *float64 `json:"sandboxCpus,omitempty"`
	SandboxMemoryBytes *int64   `json:"sandboxMemoryBytes,omitempty"`
	SandboxPIDs        *int64   `json:"sandboxPids,omitempty"`
}

// AutoUpdateOff says whether the person turned automatic updates off.
func (s Settings) AutoUpdateOff() bool {
	return s.AutoUpdate != nil && !*s.AutoUpdate
}

// File is the config file inside a config directory.
type File struct {
	path string
}

// NewFile returns the daemon's config file inside dir, such as the user's
// config directory.
func NewFile(dir string) File {
	return File{path: filepath.Join(dir, "bench-daemon", "config.json")}
}

// Path is where the file lives.
func (f File) Path() string { return f.path }

// Load reads the settings, or returns ErrNotConfigured when there is no file.
func (f File) Load() (Settings, error) {
	raw, err := os.ReadFile(f.path)
	if errors.Is(err, fs.ErrNotExist) {
		return Settings{}, ErrNotConfigured
	}
	if err != nil {
		return Settings{}, fmt.Errorf("read config file: %w", err)
	}

	var loaded Settings
	if err := json.Unmarshal(raw, &loaded); err != nil {
		return Settings{}, fmt.Errorf("parse config file %s: %w", f.path, err)
	}
	if err := loaded.Validate(); err != nil {
		return Settings{}, fmt.Errorf("config file %s: %w", f.path, err)
	}
	return loaded, nil
}

// AutoUpdate reads only the automatic-update flag, so an unpaired bench, or a
// config file that holds just the flag, still has its choice honoured. A
// missing file leaves the flag unset.
func (f File) AutoUpdate() (*bool, error) {
	raw, err := os.ReadFile(f.path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read config file: %w", err)
	}

	var stored struct {
		AutoUpdate *bool `json:"autoUpdate"`
	}
	if err := json.Unmarshal(raw, &stored); err != nil {
		return nil, fmt.Errorf("parse config file %s: %w", f.path, err)
	}
	return stored.AutoUpdate, nil
}

// SandboxCaps reads only the caps, so that a bench that is not paired still has
// them. A missing file leaves them unset.
func (f File) SandboxCaps() (SandboxCaps, error) {
	raw, err := os.ReadFile(f.path)
	if errors.Is(err, fs.ErrNotExist) {
		return SandboxCaps{}, nil
	}
	if err != nil {
		return SandboxCaps{}, fmt.Errorf("read config file: %w", err)
	}

	var stored SandboxCaps
	if err := json.Unmarshal(raw, &stored); err != nil {
		return SandboxCaps{}, fmt.Errorf("parse config file %s: %w", f.path, err)
	}
	return stored, nil
}

// SandboxDisk reads only the disk limits, so that a bench that is not paired
// still has them. A missing file leaves them unset.
func (f File) SandboxDisk() (SandboxDisk, error) {
	raw, err := os.ReadFile(f.path)
	if errors.Is(err, fs.ErrNotExist) {
		return SandboxDisk{}, nil
	}
	if err != nil {
		return SandboxDisk{}, fmt.Errorf("read config file: %w", err)
	}

	var stored SandboxDisk
	if err := json.Unmarshal(raw, &stored); err != nil {
		return SandboxDisk{}, fmt.Errorf("parse config file %s: %w", f.path, err)
	}
	return stored, nil
}

// Save writes the settings atomically, creating the directory for them when needed.
func (f File) Save(s Settings) error {
	if err := s.Validate(); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return fmt.Errorf("encode config file: %w", err)
	}

	if err := os.MkdirAll(filepath.Dir(f.path), 0o700); err != nil {
		return fmt.Errorf("create config directory: %w", err)
	}
	if err := atomicfile.Write(f.path, append(raw, '\n'), 0o600); err != nil {
		return fmt.Errorf("write config file: %w", err)
	}
	return nil
}

// Remove deletes the file. A file that is already gone is not an error.
func (f File) Remove() error {
	if err := os.Remove(f.path); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("remove config file: %w", err)
	}
	return nil
}

// Validate checks that the API URL is an http or https address and the bench id is set.
func (s Settings) Validate() error {
	parsed, err := url.Parse(s.APIURL)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return fmt.Errorf("API URL %q must be an http or https address", s.APIURL)
	}
	if s.BenchID == "" {
		return errors.New("bench id is empty")
	}
	return nil
}
