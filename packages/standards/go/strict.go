package standards

import (
	"encoding/json"
	"fmt"
	"maps"
	"regexp"
	"slices"
	"strings"
	"sync"
	"unicode/utf8"
)

// strictness is the part of a message's JSON Schema that go-jsonschema does not enforce
// on the decoded structs: it reads an explicit null as a zero value, skips null array
// entries, checks neither the bounds of array items nor the bounds of a nullable string,
// ignores the property names a schema forbids, and ignores a `not` that forbids properties
// together. scripts/generate-go.sh derives one from each schema into a generated
// <kind>_v<major>_strict.go file, and every struct decoder, the message's and each nested
// type's, runs it before its own checks.
type strictness struct {
	Nullable    bool                   `json:"nullable"`
	Properties  map[string]*strictness `json:"properties"`
	Forbidden   []string               `json:"forbidden"`
	NotTogether []string               `json:"notTogether"`
	Items       *strictness            `json:"items"`
	Keys        *strictness            `json:"keys"`
	Values      *strictness            `json:"values"`
	MaxProps    *int                   `json:"maxProperties"`
	MinItems    *int                   `json:"minItems"`
	MaxItems    *int                   `json:"maxItems"`
	MinLength   *int                   `json:"minLength"`
	MaxLength   *int                   `json:"maxLength"`
	Pattern     string                 `json:"pattern"`

	pattern *regexp.Regexp
	// root names the value these rules apply to in errors: "message" for a message, or the
	// path within the message for a nested type's rules.
	root string
}

// loadStrictness reads the JSON that scripts/generate-go.sh derived from a schema and
// compiles the patterns in it.
func loadStrictness(schema string) (*strictness, error) {
	var rules strictness
	if err := json.Unmarshal([]byte(schema), &rules); err != nil {
		return nil, fmt.Errorf("read strictness: %w", err)
	}
	if err := rules.compile("message"); err != nil {
		return nil, err
	}
	rules.root = "message"

	return &rules, nil
}

// strictnessAt returns the part of a message's rules that applies to the nested type at
// path, so that type's decoder is as strict on its own as the message decoder is around
// it. A step is a property name, or "[]" for an array's items.
func strictnessAt(load func() (*strictness, error), path ...string) func() (*strictness, error) {
	return sync.OnceValues(func() (*strictness, error) {
		rules, err := load()
		if err != nil {
			return nil, err
		}
		var root strings.Builder
		for _, step := range path {
			if step == "[]" {
				rules = rules.Items
				root.WriteString("[]")
			} else {
				rules = rules.Properties[step]
				if root.Len() > 0 {
					root.WriteString(".")
				}
				root.WriteString(step)
			}
			if rules == nil {
				return nil, fmt.Errorf("strictness has no rules for %s", root.String())
			}
		}
		at := *rules
		at.root = root.String()

		return &at, nil
	})
}

func (s *strictness) compile(path string) error {
	if s.Pattern != "" {
		pattern, err := regexp.Compile(s.Pattern)
		if err != nil {
			return fmt.Errorf("compile pattern of %s: %w", path, err)
		}
		s.pattern = pattern
	}
	for name, property := range s.Properties {
		if err := property.compile(path + "." + name); err != nil {
			return err
		}
	}
	for _, nested := range []struct {
		rules *strictness
		path  string
	}{{s.Keys, path + "{name}"}, {s.Values, path + "{value}"}} {
		if nested.rules == nil {
			continue
		}
		if err := nested.rules.compile(nested.path); err != nil {
			return err
		}
	}
	if s.Items != nil {
		return s.Items.compile(path + "[]")
	}

	return nil
}

// checkStrict rejects a message that breaks a rule go-jsonschema leaves unchecked.
// Everything else is left to the generated decoder, which runs after it.
func checkStrict(load func() (*strictness, error), message []byte) error {
	rules, err := load()
	if err != nil {
		return err
	}
	var decoded any
	if err := json.Unmarshal(message, &decoded); err != nil {
		return err
	}

	return rules.check(rules.root, decoded)
}

func (s *strictness) check(path string, value any) error {
	if value == nil {
		if !s.Nullable {
			return fmt.Errorf("field %s: must not be null", path)
		}

		return nil
	}

	switch typed := value.(type) {
	case map[string]any:
		for _, name := range s.Forbidden {
			if _, ok := typed[name]; ok {
				return fmt.Errorf("field %s.%s: must not be present", path, name)
			}
		}
		if s.allPresent(typed) {
			return fmt.Errorf("field %s: %s must not all be present", path, strings.Join(s.NotTogether, ", "))
		}
		for _, name := range slices.Sorted(maps.Keys(s.Properties)) {
			property, ok := typed[name]
			if !ok {
				continue
			}
			if err := s.Properties[name].check(path+"."+name, property); err != nil {
				return err
			}
		}

		return s.checkEntries(path, typed)
	case []any:
		return s.checkArray(path, typed)
	case string:
		return s.checkString(path, typed)
	}

	return nil
}

// checkEntries holds an object that is a record to its entry limit, its names to the key
// rules and each value of a name no property lists to the value rules.
func (s *strictness) checkEntries(path string, object map[string]any) error {
	if s.MaxProps != nil && len(object) > *s.MaxProps {
		return fmt.Errorf("field %s: must have <= %d properties", path, *s.MaxProps)
	}
	for _, name := range slices.Sorted(maps.Keys(object)) {
		if s.Keys != nil {
			if err := s.Keys.checkString(path+"{"+name+"}", name); err != nil {
				return err
			}
		}
		if _, listed := s.Properties[name]; listed || s.Values == nil {
			continue
		}
		if err := s.Values.check(path+"."+name, object[name]); err != nil {
			return err
		}
	}

	return nil
}

// allPresent reports whether the object carries every property in NotTogether, which the
// schema's not-required rule forbids together. An empty list never matches.
func (s *strictness) allPresent(object map[string]any) bool {
	if len(s.NotTogether) == 0 {
		return false
	}

	return !slices.ContainsFunc(s.NotTogether, func(name string) bool {
		_, ok := object[name]

		return !ok
	})
}

func (s *strictness) checkArray(path string, entries []any) error {
	if s.MinItems != nil && len(entries) < *s.MinItems {
		return fmt.Errorf("field %s length: must be >= %d", path, *s.MinItems)
	}
	if s.MaxItems != nil && len(entries) > *s.MaxItems {
		return fmt.Errorf("field %s length: must be <= %d", path, *s.MaxItems)
	}
	if s.Items == nil {
		return nil
	}
	for i, entry := range entries {
		if err := s.Items.check(fmt.Sprintf("%s[%d]", path, i), entry); err != nil {
			return err
		}
	}

	return nil
}

func (s *strictness) checkString(path, text string) error {
	length := utf8.RuneCountInString(text)
	if s.MinLength != nil && length < *s.MinLength {
		return fmt.Errorf("field %s length: must be >= %d", path, *s.MinLength)
	}
	if s.MaxLength != nil && length > *s.MaxLength {
		return fmt.Errorf("field %s length: must be <= %d", path, *s.MaxLength)
	}
	if s.pattern != nil && !s.pattern.MatchString(text) {
		return fmt.Errorf("field %s pattern match: must match %s", path, s.Pattern)
	}

	return nil
}
