package docker

import (
	"bytes"
	"cmp"
	"encoding/json"
	"maps"
	"regexp"
	"slices"
	"strings"
	"unicode"
)

const (
	redacted        = "[redacted]"
	maxMessageRunes = 1000
	maxMaskedBytes  = 64 << 10
	minCutBytes     = 6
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

// scrubber makes a message the engine wrote safe to put in an error. It looks
// for everything it hides in the text as the engine wrote it, since hiding one
// value first could break up another so that the rest of it is missed. The zero
// value has no secrets to mask.
type scrubber struct {
	forms []string
}

// span is a part of a message to hide, and what is shown in its place.
type span struct {
	start, end int
	shown      string
}

// newScrubber answers the scrubber that masks each of secrets, however short,
// in every form the engine may print it. Bytes that are not text reach the
// engine as U+FFFD, so it prints those values that way.
func newScrubber(secrets []string) scrubber {
	var forms []string
	for _, secret := range secrets {
		if secret == "" {
			continue
		}
		sent := string([]rune(secret))
		forms = append(forms, secret, sent, jsonEscaped(sent, true), jsonEscaped(sent, false))
	}
	slices.Sort(forms)
	return scrubber{forms: slices.Compact(forms)}
}

// message answers text with its values and URL queries hidden, trimmed and cut
// to size. Text past maxMaskedBytes is ignored, which bounds the search.
func (s scrubber) message(text string) string {
	text = text[:min(len(text), maxMaskedBytes)]
	values := s.values(text)
	end := s.cutStart(text, values)

	var kept strings.Builder
	at := 0
	for _, hidden := range joined(slices.Concat(values, queries(text, values))) {
		if hidden.start >= end {
			break
		}
		kept.WriteString(text[at:hidden.start])
		kept.WriteString(hidden.shown)
		at = hidden.end
	}
	if at < end {
		kept.WriteString(text[at:end])
	}

	runes := []rune(strings.TrimSpace(kept.String()))
	return string(runes[:min(len(runes), maxMessageRunes)])
}

// values answers where text holds a whole value.
func (s scrubber) values(text string) []span {
	var found []span
	for _, form := range s.forms {
		for from := 0; ; {
			offset := strings.Index(text[from:], form)
			if offset < 0 {
				break
			}
			start := from + offset
			found = append(found, span{start: start, end: start + len(form), shown: redacted})
			from = start + 1
		}
	}
	return joined(found)
}

// cutStart answers where a value cut short at the end of text begins, or the
// length of text if none was. Trailing space may follow the cut. The end of a
// whole value is not a cut one, though it may also begin a longer value.
func (s scrubber) cutStart(text string, values []span) int {
	first := len(text)
	for _, said := range []string{text, strings.TrimRightFunc(text, unicode.IsSpace)} {
		start := len(said) - s.cutLength(said)
		masked := slices.ContainsFunc(values, func(v span) bool { return v.start <= start && len(said) <= v.end })
		if start < len(said) && !masked {
			first = min(first, start)
		}
	}
	return first
}

// cutLength is how many bytes at the end of text begin a value without
// finishing it. Under minCutBytes it is 0, since ordinary words end that way.
func (s scrubber) cutLength(text string) int {
	longest := 0
	for _, form := range s.forms {
		for length := min(len(form)-1, len(text)); length >= max(longest+1, minCutBytes); length-- {
			if strings.HasSuffix(text, form[:length]) {
				longest = length
			}
		}
	}
	return longest
}

// queries answers where text holds the query of a URL. A space or quote inside
// a value does not end the query the value is in.
func queries(text string, values []span) []span {
	unbroken := []byte(text)
	for _, value := range values {
		for i := value.start; i < value.end; i++ {
			if strings.IndexByte(" \t\n\f\r\"'", text[i]) >= 0 {
				unbroken[i] = 'x'
			}
		}
	}

	var found []span
	for _, match := range locationQuery.FindAllSubmatchIndex(unbroken, -1) {
		found = append(found, span{start: match[3], end: match[1]})
	}
	for _, match := range namedQuery.FindAllIndex(unbroken, -1) {
		found = append(found, span{start: match[0], end: match[1]})
	}
	return found
}

// joined answers spans in order, with those that overlap made one that shows
// what the first of them shows.
func joined(spans []span) []span {
	slices.SortStableFunc(spans, func(a, b span) int { return cmp.Compare(a.start, b.start) })
	var apart []span
	for _, next := range spans {
		if last := len(apart) - 1; last >= 0 && next.start < apart[last].end {
			apart[last].end = max(apart[last].end, next.end)
			continue
		}
		apart = append(apart, next)
	}
	return apart
}

func jsonEscaped(value string, escapeHTML bool) string {
	var encoded bytes.Buffer
	encoder := json.NewEncoder(&encoded)
	encoder.SetEscapeHTML(escapeHTML)
	if err := encoder.Encode(value); err != nil {
		return value
	}
	quoted := strings.TrimSuffix(encoded.String(), "\n")
	return quoted[1 : len(quoted)-1]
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
