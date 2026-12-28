// Package redact masks known secret values in text before it is logged or reported.
package redact

import (
	"bytes"
	"cmp"
	"encoding/json"
	"slices"
	"strings"
)

const (
	minLength = 6
	marker    = "[redacted]"
)

// Replacer replaces secret values in text. Each value is also replaced in its JSON
// string-escaped forms, since a program may print it inside JSON. Values shorter
// than six bytes are left alone, so ordinary short output such as true or 1 is
// not mangled. Every value is looked for in the text as it was given, since
// masking one that lies inside another, or overlaps it, would leave the rest of
// the other to be read. The zero value replaces nothing.
type Replacer struct {
	// forms are the values and their escaped forms, the longest first.
	forms []string
}

// New answers the Replacer that masks each of values.
func New(values []string) Replacer {
	var forms []string
	seen := map[string]bool{}
	add := func(form string) {
		if len(form) >= minLength && !seen[form] {
			seen[form] = true
			forms = append(forms, form)
		}
	}
	for _, value := range values {
		if len(value) < minLength {
			continue
		}
		add(value)
		add(jsonEscaped(value, true))
		add(jsonEscaped(value, false))
	}
	if len(forms) == 0 {
		return Replacer{}
	}

	slices.SortStableFunc(forms, func(a, b string) int { return cmp.Compare(len(b), len(a)) })
	return Replacer{forms: forms}
}

// Redact answers text with every value masked.
func (r Replacer) Redact(text string) string {
	masked, _ := mask(text, r.values(text), len(text))
	return masked
}

// RedactTruncated is Redact for text that may have been cut short: it also
// drops a trailing run of at least six bytes that is the start of a value, which
// Redact cannot recognise.
func (r Replacer) RedactTruncated(text string) string {
	values := r.values(text)
	end := len(text)
	if length := r.unfinished(text); length >= minLength {
		start := end - length
		if !slices.ContainsFunc(values, func(v span) bool { return v.start <= start && v.end == end }) {
			end = start
		}
	}
	masked, _ := mask(text, values, end)
	return masked
}

// span is a part of a text that holds a value. shown says its marker has been
// passed on already.
type span struct {
	start, end int
	shown      bool
}

// values answers where text holds a whole value, those that overlap made one.
func (r Replacer) values(text string) []span {
	var found []span
	for _, form := range r.forms {
		for from := 0; ; {
			offset := strings.Index(text[from:], form)
			if offset < 0 {
				break
			}
			start := from + offset
			found = append(found, span{start: start, end: start + len(form)})
			from = start + 1
		}
	}
	return joined(found)
}

// joined answers spans in order, with those that overlap made one.
func joined(spans []span) []span {
	slices.SortStableFunc(spans, func(a, b span) int { return cmp.Compare(a.start, b.start) })
	var apart []span
	for _, next := range spans {
		if last := len(apart) - 1; last >= 0 && next.start < apart[last].end {
			apart[last].end = max(apart[last].end, next.end)
			apart[last].shown = apart[last].shown || next.shown
			continue
		}
		apart = append(apart, next)
	}
	return apart
}

// mask answers text up to end with a marker for each value that starts before
// it, and how far into text that accounts for, which is past end when a value
// runs beyond it.
func mask(text string, values []span, end int) (string, int) {
	var kept strings.Builder
	at := 0
	for _, value := range values {
		if value.start >= end {
			break
		}
		if !value.shown {
			kept.WriteString(text[at:value.start])
			kept.WriteString(marker)
		}
		at = value.end
	}
	if at < end {
		kept.WriteString(text[at:end])
		at = end
	}
	return kept.String(), at
}

// unfinished is how many bytes at the end of text are the start of a value that
// is not whole in it.
func (r Replacer) unfinished(text string) int {
	for length := min(r.Overlap(), len(text)); length > 0; length-- {
		for _, form := range r.forms {
			if len(form) > length && strings.HasPrefix(form, text[len(text)-length:]) {
				return length
			}
		}
	}
	return 0
}

// Overlap is how many bytes of a value can straddle the front of a window of
// text without the value being whole inside it.
func (r Replacer) Overlap() int {
	if len(r.forms) == 0 {
		return 0
	}
	return len(r.forms[0]) - 1
}

// WithoutCutFront drops the leading bytes of text that are the end of a value
// whose beginning was cut off, which Redact cannot recognise. A value that
// starts in those bytes and runs past them is dropped with them.
func (r Replacer) WithoutCutFront(text string) string {
	length := r.cutFront(text)
	if length == 0 {
		return text
	}
	for _, value := range r.values(text) {
		if value.start == 0 && value.end >= length {
			return text
		}
		if value.start < length {
			length = max(length, value.end)
		}
	}
	return text[length:]
}

// cutFront is how many bytes at the start of text are the end of a value that
// is not whole in it.
func (r Replacer) cutFront(text string) int {
	for length := min(r.Overlap(), len(text)); length > 0; length-- {
		for _, form := range r.forms {
			if len(form) > length && strings.HasSuffix(form, text[:length]) {
				return length
			}
		}
	}
	return 0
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
