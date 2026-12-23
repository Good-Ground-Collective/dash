package redact_test

import (
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/redact"
)

func TestRedactJSON(t *testing.T) {
	cases := []struct {
		name        string
		document    string
		want        string
		wantChanged bool
	}{
		{
			"values in nested strings and keys",
			`{"a":["x ` + secret + `",{"` + secret + `":1.50}]}`,
			`{"a":["x [redacted]",{"[redacted]":1.50}]}`,
			true,
		},
		{
			"a value cut short before an ellipsis",
			`{"summary":"token ` + secret[:10] + `…"}`,
			`{"summary":"token …"}`,
			true,
		},
		{"nothing to mask", `{ "b": 2, "a": "<ok>" }`, `{ "b": 2, "a": "<ok>" }`, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, changed, err := redact.New([]string{secret}).RedactJSON([]byte(tc.document))

			if err != nil || string(got) != tc.want || changed != tc.wantChanged {
				t.Errorf("RedactJSON(%q) = %q, %t, %v; want %q, %t", tc.document, got, changed, err, tc.want, tc.wantChanged)
			}
		})
	}
}
