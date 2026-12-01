// Package configcache keeps the last config Dash sent for a bench, so a daemon
// that starts while Dash is unreachable can begin from it.
package configcache

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// File is the cache file. An empty path is a cache that keeps nothing.
type File struct {
	path string
}

// New returns the cache file at path.
func New(path string) File { return File{path: path} }

type entry struct {
	APIURL  string                  `json:"apiUrl"`
	BenchID string                  `json:"benchId"`
	ETag    string                  `json:"etag"`
	Config  standards.BenchConfigV1 `json:"config"`
}

// Load returns the cached config for this bench, and false when there is none.
// A config cached for another Dash or bench is none. A file that cannot be
// read is returned as an error, and is none too.
func (f File) Load(apiURL, benchID string) (dash.ConfigAnswer, bool, error) {
	if f.path == "" {
		return dash.ConfigAnswer{}, false, nil
	}
	raw, err := os.ReadFile(f.path)
	if errors.Is(err, fs.ErrNotExist) {
		return dash.ConfigAnswer{}, false, nil
	}
	if err != nil {
		return dash.ConfigAnswer{}, false, fmt.Errorf("read config cache: %w", err)
	}

	var cached entry
	if err := json.Unmarshal(raw, &cached); err != nil {
		return dash.ConfigAnswer{}, false, fmt.Errorf("parse config cache %s: %w", f.path, err)
	}
	if cached.APIURL != apiURL || cached.BenchID != benchID {
		return dash.ConfigAnswer{}, false, nil
	}
	return dash.ConfigAnswer{Config: cached.Config, ETag: cached.ETag}, true, nil
}

// Save replaces the cache with answer, which is the config Dash sent for this
// bench. It writes a new file and renames it, so a crash leaves the old one.
func (f File) Save(apiURL, benchID string, answer dash.ConfigAnswer) error {
	if f.path == "" {
		return nil
	}
	raw, err := json.Marshal(entry{APIURL: apiURL, BenchID: benchID, ETag: answer.ETag, Config: answer.Config})
	if err != nil {
		return fmt.Errorf("encode config cache: %w", err)
	}

	if err := os.MkdirAll(filepath.Dir(f.path), 0o700); err != nil {
		return fmt.Errorf("create config cache directory: %w", err)
	}
	temp := f.path + ".tmp"
	if err := os.WriteFile(temp, raw, 0o600); err != nil {
		return fmt.Errorf("write config cache: %w", err)
	}
	if err := os.Rename(temp, f.path); err != nil {
		return fmt.Errorf("replace config cache: %w", err)
	}
	return nil
}
