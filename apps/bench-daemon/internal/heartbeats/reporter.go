package heartbeats

import (
	"encoding/json"
	"os"
	"regexp"
)

var reporterNamePattern = regexp.MustCompile(`^[\w.-]{1,100}$`)

// ReporterName is the agent name the bench's heartbeats are reported under. It
// is the name the hooks' relay would use, so a session reports under one name
// whether the daemon or the hooks send it: DASH_REPORTER_NAME when getenv has
// one, else the name in the hooks' own config file at hooksConfigPath, and
// otherwise fallback. A value that is not a valid name is passed over. Only the
// name is read from the file, never its key.
func ReporterName(getenv func(string) string, hooksConfigPath, fallback string) string {
	if getenv != nil {
		if override := getenv("DASH_REPORTER_NAME"); reporterNamePattern.MatchString(override) {
			return override
		}
	}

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
