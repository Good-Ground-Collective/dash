package docker

import (
	"cmp"
	"encoding/json"
	"maps"
	"regexp"
	"slices"
	"strings"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/redact"
)

const (
	maxMessageRunes = 1000
	redactMinLength = 6
)

var (
	// locationQuery is the query of a URL of any scheme, or of a path. A query
	// holds a letter, a digit or an equals sign, so the question mark ending a
	// sentence is not one.
	locationQuery = regexp.MustCompile(`((?:[a-zA-Z][a-zA-Z0-9+.-]*://|/)[^\s"'?]*)\?[^\s"']*[a-zA-Z0-9=][^\s"']*`)
	// namedQuery is a query with a named parameter after anything else, such as
	// a bare host.
	namedQuery = regexp.MustCompile(`\?[a-zA-Z0-9_.%\[\]-]+=[^\s"']*`)
)

// scrubber makes a message the engine wrote safe to put in an error. The zero
// value has no secrets to mask.
type scrubber struct {
	long  redact.Replacer
	short []string
}

// newScrubber answers the scrubber that masks each of secrets. redact leaves
// values under six bytes alone so ordinary output is not mangled, but no value
// may reach an error, so those are masked here wherever they occur.
func newScrubber(secrets []string) scrubber {
	var short []string
	for _, secret := range secrets {
		if secret != "" && len(secret) < redactMinLength {
			short = append(short, secret, jsonEscaped(secret))
		}
	}
	slices.SortFunc(short, func(a, b string) int { return cmp.Or(cmp.Compare(len(b), len(a)), cmp.Compare(a, b)) })
	return scrubber{long: redact.New(secrets), short: slices.Compact(short)}
}

func (s scrubber) message(text string) string {
	text = s.long.RedactTruncated(strings.TrimSpace(text))
	if len(s.short) > 0 {
		pairs := make([]string, 0, 2*len(s.short))
		for _, secret := range s.short {
			pairs = append(pairs, secret, "[redacted]")
		}
		text = strings.NewReplacer(pairs...).Replace(text)
	}
	text = locationQuery.ReplaceAllString(text, "$1")
	text = namedQuery.ReplaceAllString(text, "")

	runes := []rune(text)
	if len(runes) <= maxMessageRunes {
		return text
	}
	return string(runes[:maxMessageRunes])
}

func jsonEscaped(value string) string {
	encoded, err := json.Marshal(value)
	if err != nil {
		return value
	}
	return string(encoded[1 : len(encoded)-1])
}

// environmentValues answers the value of each NAME=value entry of env.
func environmentValues(env []string) []string {
	var values []string
	for _, entry := range env {
		if _, value, ok := strings.Cut(entry, "="); ok {
			values = append(values, value)
		}
	}
	return values
}

func buildArgValues(args map[string]string) []string {
	return slices.Collect(maps.Values(args))
}
