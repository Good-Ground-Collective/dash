package redact

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"
)

const ellipsis = "…"

// RedactJSON answers the JSON document with every value masked in its strings
// and keys, and whether that changed anything. An unchanged document is
// answered byte for byte. A string that was cut short, with or without an
// ellipsis, is also masked where the cut left only the start of a value.
func (r Replacer) RedactJSON(document []byte) ([]byte, bool, error) {
	if r.replacer == nil {
		return document, false, nil
	}

	decoder := json.NewDecoder(bytes.NewReader(document))
	decoder.UseNumber()
	var decoded any
	if err := decoder.Decode(&decoded); err != nil {
		return nil, false, fmt.Errorf("read a document to mask: %w", err)
	}
	masked, changed := r.redactDecoded(decoded)
	if !changed {
		return document, false, nil
	}

	var encoded bytes.Buffer
	encoder := json.NewEncoder(&encoded)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(masked); err != nil {
		return nil, false, fmt.Errorf("write a masked document: %w", err)
	}
	return bytes.TrimSuffix(encoded.Bytes(), []byte("\n")), true, nil
}

func (r Replacer) redactDecoded(value any) (any, bool) {
	changed := false
	switch value := value.(type) {
	case string:
		masked := r.redactString(value)
		return masked, masked != value
	case []any:
		for i, element := range value {
			masked, elementChanged := r.redactDecoded(element)
			value[i], changed = masked, changed || elementChanged
		}
		return value, changed
	case map[string]any:
		object := make(map[string]any, len(value))
		for key, element := range value {
			maskedKey := r.redactString(key)
			masked, elementChanged := r.redactDecoded(element)
			object[maskedKey], changed = masked, changed || elementChanged || maskedKey != key
		}
		return object, changed
	default:
		return value, false
	}
}

func (r Replacer) redactString(text string) string {
	kept, cut := strings.CutSuffix(text, ellipsis)
	if !cut {
		return r.RedactTruncated(text)
	}
	return r.RedactTruncated(kept) + ellipsis
}
