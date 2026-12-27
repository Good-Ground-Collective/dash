package sandbox

import (
	"errors"
	"io"
	"strings"
	"testing"
)

func TestAFileThatChangesSizeIsAnError(t *testing.T) {
	cases := []struct {
		name, content string
		changed       bool
	}{
		{"as it was", "four", false},
		{"shrank", "thr", true},
		{"grew", "fives", true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := copyExactly(io.Discard, strings.NewReader(tc.content), 4)

			if errors.Is(err, errFileChanged) != tc.changed {
				t.Errorf("copyExactly(%q) = %v, want changed %v", tc.content, err, tc.changed)
			}
		})
	}
}
