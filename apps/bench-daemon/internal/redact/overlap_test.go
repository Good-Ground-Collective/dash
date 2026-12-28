package redact_test

import (
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/redact"
)

const (
	user = "postgres"
	url  = "postgres://user:pw@host/db"
)

func TestEveryValueIsLookedForInTheTextAsGiven(t *testing.T) {
	replacer := redact.New([]string{user, url, "host/db?sslmode"})
	cases := []struct {
		name, text, redacted, truncated string
	}{
		{"one value inside another", "at " + url + " now", "at [redacted] now", "at [redacted] now"},
		{"the short value alone", "as " + user + ".", "as [redacted].", "as [redacted]."},
		{"cut inside the longer value", "at postgres://user:p", "at [redacted]://user:p", "at "},
		{"cut just past the shorter value", "at postgres:", "at [redacted]:", "at "},
		{"two values that overlap", url + "?sslmode=x", "[redacted]=x", "[redacted]=x"},
		{"cut inside the second of two that overlap", url + "?sslm", "[redacted]?sslm", "[redacted]"},
		{"two values that touch", user + user, "[redacted][redacted]", "[redacted][redacted]"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := replacer.Redact(tc.text); got != tc.redacted {
				t.Errorf("Redact(%q) = %q, want %q", tc.text, got, tc.redacted)
			}
			if got := replacer.RedactTruncated(tc.text); got != tc.truncated {
				t.Errorf("RedactTruncated(%q) = %q, want %q", tc.text, got, tc.truncated)
			}
		})
	}
}

func TestRedactJSONMasksACutValueThatHoldsAnother(t *testing.T) {
	document := `{"summary":"at postgres://user:p…","other":"at postgres://user:p"}`

	got, changed, err := redact.New([]string{user, url}).RedactJSON([]byte(document))

	if want := `{"other":"at ","summary":"at …"}`; err != nil || !changed || string(got) != want {
		t.Errorf("RedactJSON(%q) = %q, %t, %v; want %q", document, got, changed, err, want)
	}
}

func TestStreamMasksOverlappingValuesSplitAtAnyByte(t *testing.T) {
	cases := []struct {
		name, text, want string
		values           []string
	}{
		{"one value inside another", "at " + url + " now", "at [redacted] now", []string{user, url}},
		{"two values that overlap", "x abcdefghij y", "x [redacted] y", []string{"abcdefg", "defghij"}},
		{"a value that ends as it starts", "x secret-s y", "x [redacted] y", []string{"secret-s"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			for first := range len(tc.text) + 1 {
				for second := first; second <= len(tc.text); second++ {
					stream := redact.New(tc.values).Stream()

					got := stream.Next(tc.text[:first]) + stream.Next(tc.text[first:second]) + stream.Next(tc.text[second:])

					if leaksPart(got, tc.values) || !strings.HasPrefix(tc.want, strings.TrimSuffix(got, " y")) {
						t.Errorf("split at %d and %d = %q, want %q", first, second, got, tc.want)
					}
				}
			}
		})
	}
}

// leaksPart says whether got shows four bytes in a row of any value.
func leaksPart(got string, values []string) bool {
	for _, value := range values {
		for i := 0; i+4 <= len(value); i++ {
			if strings.Contains(got, value[i:i+4]) {
				return true
			}
		}
	}
	return false
}

func TestWithoutCutFrontKeepsNoPartOfAValueThatStartsInTheDroppedBytes(t *testing.T) {
	cases := []struct {
		name, text, want string
		values           []string
	}{
		{"a value overlapping the cut one", "tail-of-first and-second rest", " rest", []string{"xxxx-tail-of", "of-first and-second"}},
		{"a whole value at the front", "-abcdef- rest", "-abcdef- rest", []string{"-abcdef-"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := redact.New(tc.values).WithoutCutFront(tc.text); got != tc.want {
				t.Errorf("WithoutCutFront(%q) = %q, want %q", tc.text, got, tc.want)
			}
		})
	}
}
