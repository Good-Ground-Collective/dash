package harness

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// maxSettingsPathRunes keeps a reason that names the settings file short enough
// for bench.info.
const maxSettingsPathRunes = 300

// ClaudeSettings are the user settings of the bench's Claude Code, which every
// run's Claude Code reads too. A credential helper or an environment block there
// can replace the token a run is given or send it to another address, and the
// daemon cannot override either.
type ClaudeSettings struct {
	// ConfigDir is the CLAUDE_CONFIG_DIR runners inherit. Empty means .claude
	// under Home.
	ConfigDir string
	Home      string
}

// Blocker says whether the settings keep the bench from taking tasks, and why,
// naming the file and the settings but no value. It reads the file each time. A
// missing file blocks nothing. A file whose settings cannot be known blocks.
func (s ClaudeSettings) Blocker(context.Context) (reason string, blocked bool) {
	folder := s.ConfigDir
	if folder == "" {
		folder = filepath.Join(s.Home, ".claude")
	}
	if !filepath.IsAbs(folder) {
		return "Taking no tasks: the Claude config folder is not an absolute path, so its settings cannot be checked. Set CLAUDE_CONFIG_DIR to an absolute path.", true
	}
	path := filepath.Join(folder, "settings.json")

	settings, err := readSettings(path)
	if errors.Is(err, fs.ErrNotExist) {
		return "", false
	}
	if err != nil {
		return fmt.Sprintf("Taking no tasks: the Claude settings cannot be read as a JSON object, so they cannot be checked: %s", ShortPath(path)), true
	}

	found := redirecting(settings)
	if len(found) == 0 {
		return "", false
	}
	them := "it"
	if len(found) > 1 {
		them = "them"
	}
	return fmt.Sprintf("Taking no tasks: the Claude settings set %s, which can replace or redirect a run's Claude token. Remove %s from %s",
		strings.Join(found, " and "), them, ShortPath(path)), true
}

// readSettings reads the JSON object in the file at path. Anything but a regular
// file is refused without being opened, since reading a pipe would not end.
func readSettings(path string) (map[string]json.RawMessage, error) {
	info, err := os.Stat(path)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, errors.New("not a regular file")
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}

	var settings map[string]json.RawMessage
	if err := json.Unmarshal(raw, &settings); err != nil {
		return nil, err
	}
	if settings == nil {
		return nil, errors.New("not a JSON object")
	}
	return settings, nil
}

// redirecting names the settings that can replace or redirect a run's token. A
// null or empty one does neither. One of another type counts as set.
func redirecting(settings map[string]json.RawMessage) []string {
	var found []string
	if raw, ok := settings["apiKeyHelper"]; ok {
		var helper string
		if err := json.Unmarshal(raw, &helper); err != nil || helper != "" {
			found = append(found, "apiKeyHelper")
		}
	}
	if raw, ok := settings["env"]; ok {
		var env map[string]json.RawMessage
		if err := json.Unmarshal(raw, &env); err != nil || len(env) != 0 {
			found = append(found, "env")
		}
	}
	return found
}

// ShortPath is path, or its end when it is too long to name whole in a reason
// for bench.info.
func ShortPath(path string) string {
	runes := []rune(path)
	if len(runes) <= maxSettingsPathRunes {
		return path
	}
	return "..." + string(runes[len(runes)-maxSettingsPathRunes:])
}
