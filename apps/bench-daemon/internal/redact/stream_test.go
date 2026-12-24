package redact_test

import (
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/redact"
)

const secret = "fake-secret-value"

func TestStreamMasksAValueSplitAtAnyByte(t *testing.T) {
	text := "before " + secret + " after"
	for cut := range len(text) + 1 {
		stream := redact.New([]string{secret}).Stream()

		got := stream.Next(text[:cut]) + stream.Next(text[cut:])

		if want := "before [redacted] after"; got != want {
			t.Errorf("split at %d = %q, want %q", cut, got, want)
		}
	}
}

func TestStreamMasksAValueThatArrivesByteByByte(t *testing.T) {
	stream := redact.New([]string{secret}).Stream()

	var got strings.Builder
	for i := range len(secret) {
		got.WriteString(stream.Next(secret[i : i+1]))
	}

	if want := "[redacted]"; got.String() != want {
		t.Errorf("pieces = %q, want %q", got.String(), want)
	}
}

func TestStreamSetReplacerMasksALaterValueAndKeepsWhatIsHeld(t *testing.T) {
	const later = "later-secret-value"
	stream := redact.New([]string{secret}).Stream()

	got := stream.Next("a " + secret[:8])
	stream.SetReplacer(redact.New([]string{secret, later}))
	got += stream.Next(secret[8:] + " and " + later)

	if want := "a [redacted] and [redacted]"; got != want {
		t.Errorf("pieces around SetReplacer = %q, want %q", got, want)
	}
}

func TestRedactTruncatedDropsAValueCutShort(t *testing.T) {
	cases := []struct {
		name string
		text string
		want string
	}{
		{"cut inside a value", "token " + secret[:10], "token "},
		{"too short to tell", "token " + secret[:3], "token " + secret[:3]},
		{"a whole value", "token " + secret, "token [redacted]"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := redact.New([]string{secret}).RedactTruncated(tc.text); got != tc.want {
				t.Errorf("RedactTruncated(%q) = %q, want %q", tc.text, got, tc.want)
			}
		})
	}
}
