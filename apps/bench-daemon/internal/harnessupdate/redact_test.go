package harnessupdate_test

import (
	"strings"
	"testing"
	"unicode/utf16"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harnessupdate"
)

func TestTailUnitsKeepsTheEndWithinTheLimit(t *testing.T) {
	cases := []struct {
		name   string
		output string
		limit  int
		want   string
	}{
		{name: "short output is kept whole", output: "all of it", limit: 20, want: "all of it"},
		{name: "long output keeps its end", output: "0123456789", limit: 4, want: "6789"},
		{name: "a surrogate pair is not cut in half", output: "ab\U0001F600cd", limit: 3, want: "cd"},
		{name: "a limit above the tail limit is capped", output: strings.Repeat("x", 5000), limit: 9000, want: strings.Repeat("x", 4000)},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := harnessupdate.TailUnits(tc.output, tc.limit)
			if diff := cmp.Diff(tc.want, got); diff != "" {
				t.Errorf("TailUnits(%q, %d) differs (-want +got):\n%s", tc.output, tc.limit, diff)
			}
			if units := len(utf16.Encode([]rune(got))); units > tc.limit {
				t.Errorf("TailUnits(%q, %d) is %d UTF-16 units, want at most %d", tc.output, tc.limit, units, tc.limit)
			}
		})
	}
}
