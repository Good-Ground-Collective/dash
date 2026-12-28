package runscope

import (
	"strings"
	"testing"
	"unicode"
	"unicode/utf8"
)

func TestFoldedAgreesWithEqualFold(t *testing.T) {
	for r := range rune(unicode.MaxRune + 1) {
		if !utf8.ValidRune(r) {
			continue
		}
		name, other := string(r), string(unicode.SimpleFold(r))
		if got := folded(name); !strings.EqualFold(got, name) || got != folded(other) {
			t.Fatalf("folded(%q) = %q and folded(%q) = %q, want one form equal to both", name, got, other, folded(other))
		}
	}
}
