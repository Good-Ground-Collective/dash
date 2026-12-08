package missions

import (
	"bytes"
	"cmp"
	"encoding/json"
	"slices"
	"strings"
)

// redactor replaces the environment file's values in what a command printed
// before anything is logged or reported. Each value is also replaced in its
// JSON string-escaped forms, since a command may print it inside JSON. Values
// shorter than minRedactedLen bytes are left alone, so ordinary short output
// such as true or 1 is not mangled.
type redactor struct {
	replacer *strings.Replacer
	forms    []string
}

func newRedactor(values []string) redactor {
	var forms []string
	seen := map[string]bool{}
	add := func(form string) {
		if len(form) >= minRedactedLen && !seen[form] {
			seen[form] = true
			forms = append(forms, form)
		}
	}
	for _, value := range values {
		if len(value) < minRedactedLen {
			continue
		}
		add(value)
		add(jsonEscaped(value, true))
		add(jsonEscaped(value, false))
	}
	if len(forms) == 0 {
		return redactor{}
	}

	slices.SortStableFunc(forms, func(a, b string) int { return cmp.Compare(len(b), len(a)) })
	pairs := make([]string, 0, 2*len(forms))
	for _, form := range forms {
		pairs = append(pairs, form, redactedMarker)
	}
	return redactor{replacer: strings.NewReplacer(pairs...), forms: forms}
}

func (r redactor) redact(text string) string {
	if r.replacer == nil {
		return text
	}
	return r.replacer.Replace(text)
}

// overlap is how many bytes of a value can straddle the front of a window of
// text without the value being whole inside it.
func (r redactor) overlap() int {
	if len(r.forms) == 0 {
		return 0
	}
	return len(r.forms[0]) - 1
}

// withoutCutFront drops the leading bytes of text that are the end of a value
// whose beginning was cut off, which redact cannot recognise.
func (r redactor) withoutCutFront(text string) string {
	for length := min(r.overlap(), len(text)); length > 0; length-- {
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
