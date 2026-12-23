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
// not mangled. The zero value replaces nothing.
type Replacer struct {
	replacer *strings.Replacer
	forms    []string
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
	pairs := make([]string, 0, 2*len(forms))
	for _, form := range forms {
		pairs = append(pairs, form, marker)
	}
	return Replacer{replacer: strings.NewReplacer(pairs...), forms: forms}
}

// Redact answers text with every value masked.
func (r Replacer) Redact(text string) string {
	if r.replacer == nil {
		return text
	}
	return r.replacer.Replace(text)
}

// RedactTruncated is Redact for text that may have been cut short: it also
// drops a trailing run of at least six bytes that is the start of a value, which
// Redact cannot recognise.
func (r Replacer) RedactTruncated(text string) string {
	text = r.Redact(text)
	if length := r.unfinished(text); length >= minLength {
		return text[:len(text)-length]
	}
	return text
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
// whose beginning was cut off, which Redact cannot recognise.
func (r Replacer) WithoutCutFront(text string) string {
	for length := min(r.Overlap(), len(text)); length > 0; length-- {
		for _, form := range r.forms {
			if len(form) > length && strings.HasSuffix(form, text[:length]) {
				return text[length:]
			}
		}
	}
	return text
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
