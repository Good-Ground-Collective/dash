package backoff_test

import (
	"fmt"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backoff"
)

func TestDelayDoublesWithEachFailureUpToTheMaximum(t *testing.T) {
	tests := []struct {
		failures int
		ceiling  time.Duration
	}{
		{1, time.Second},
		{2, 2 * time.Second},
		{4, 8 * time.Second},
		{20, 5 * time.Minute},
		{1000, 5 * time.Minute},
	}
	for _, test := range tests {
		t.Run(fmt.Sprintf("%d failures", test.failures), func(t *testing.T) {
			for range 50 {
				got := backoff.Delay(test.failures, 0, 0)
				if got < test.ceiling/2 || got > test.ceiling {
					t.Fatalf("Delay(%d) = %v, want between %v and %v", test.failures, got, test.ceiling/2, test.ceiling)
				}
			}
		})
	}
}

func TestDelayUsesTheBoundsItIsGiven(t *testing.T) {
	for range 50 {
		got := backoff.Delay(10, 10*time.Millisecond, 40*time.Millisecond)
		if got < 20*time.Millisecond || got > 40*time.Millisecond {
			t.Fatalf("Delay() = %v, want between 20ms and 40ms", got)
		}
	}
}
