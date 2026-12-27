package tasks

import (
	"testing"
	"time"
)

func TestRefreshWaitIsNeverShorterThanACheckAndGrows(t *testing.T) {
	cases := []struct {
		name            string
		unhelped        int
		every           time.Duration
		atLeast, atMost time.Duration
	}{
		{"the first", 1, 30 * time.Second, 30 * time.Second, 30 * time.Second},
		{"the second", 2, 30 * time.Second, 30 * time.Second, time.Minute},
		{"a later one", 20, 30 * time.Second, 30 * time.Second, time.Minute},
		{"a grown one", 20, time.Second, 30 * time.Second, time.Minute},
		{"checks further apart than the longest wait", 3, 2 * time.Minute, 2 * time.Minute, 2 * time.Minute},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			for range 1000 {
				if got := refreshWait(tc.unhelped, tc.every); got < tc.atLeast || got > tc.atMost {
					t.Fatalf("refreshWait(%d, %v) = %v, want from %v to %v", tc.unhelped, tc.every, got, tc.atLeast, tc.atMost)
				}
			}
		})
	}
}
