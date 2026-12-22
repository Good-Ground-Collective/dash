package harnessupdate

import (
	"regexp"
	"strings"
	"unicode/utf16"
	"unicode/utf8"
)

const (
	maxTailUnits = 4000
	redacted     = "[redacted]"
)

var (
	authorizationValue = regexp.MustCompile(`(?i)\bauthorization\b[:=\s]+(?:(?:bearer|basic|token)\s+)?\S+`)
	bearerToken        = regexp.MustCompile(`(?i)\bbearer\s+\S+`)
	secretAssignment   = regexp.MustCompile(`(?i)\b([A-Za-z0-9_.-]*(?:token|secret|password|passwd|api[_-]?key|credential|auth)[A-Za-z0-9_.-]*)\s*[=:]\s*\S+`)
	prefixedSecret     = regexp.MustCompile(`\b(?:sk|ghp|gho|ghu|ghs|ghr|github_pat|npm|dash|xox[abprs])[_-][A-Za-z0-9_-]{8,}`)
	addressPassword    = regexp.MustCompile(`://[^/\s:@]+:[^/\s@]+@`)
)

// Tail is what to send Dash of a command's output: secrets masked, anything
// that is not valid text or is a control character other than a line break
// or tab dropped, and trimmed to the last 4000 UTF-16 code units, the length
// Dash counts, which hold the outcome.
func Tail(output string) string {
	return TailUnits(output, maxTailUnits)
}

// TailUnits is Tail trimmed to the last limit UTF-16 code units instead of
// 4000, for a field Dash allows fewer in.
func TailUnits(output string, limit int) string {
	cleaned := strings.Map(func(r rune) rune {
		if r == utf8.RuneError || (r < ' ' && r != '\n' && r != '\t') || r == 0x7f {
			return -1
		}
		return r
	}, output)

	cleaned = authorizationValue.ReplaceAllString(cleaned, "Authorization: "+redacted)
	cleaned = bearerToken.ReplaceAllString(cleaned, "Bearer "+redacted)
	cleaned = secretAssignment.ReplaceAllString(cleaned, "$1="+redacted)
	cleaned = prefixedSecret.ReplaceAllString(cleaned, redacted)
	cleaned = addressPassword.ReplaceAllString(cleaned, "://"+redacted+"@")

	return lastUnits(strings.TrimSpace(cleaned), min(limit, maxTailUnits))
}

// lastUnits keeps the end of text that fits in limit UTF-16 code units
// without cutting a character in half.
func lastUnits(text string, limit int) string {
	runes := []rune(text)
	units := 0
	start := len(runes)
	for start > 0 {
		width := utf16.RuneLen(runes[start-1])
		if units+width > limit {
			break
		}
		units += width
		start--
	}
	return string(runes[start:])
}
