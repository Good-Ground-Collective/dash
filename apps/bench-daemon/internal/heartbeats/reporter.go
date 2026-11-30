package heartbeats

import (
	"encoding/json"
	"os"
	"regexp"
)

var reporterNamePattern = regexp.MustCompile(`^[\w.-]{1,100}$`)

// ReporterName is the agent name the bench's heartbeats are reported under. It
// is the name in the hooks' own config file at hooksConfigPath, so a session
// reports under one name whether the daemon or the hooks' relay sends it, and
// otherwise fallback. Only the name is read from the file, never its key.
func ReporterName(hooksConfigPath, fallback string) string {
	raw, err := os.ReadFile(hooksConfigPath)
	if err != nil {
		return fallback
	}

	var config struct {
		ReporterName string `json:"reporterName"`
	}
	if err := json.Unmarshal(raw, &config); err != nil || !reporterNamePattern.MatchString(config.ReporterName) {
		return fallback
	}
	return config.ReporterName
}
