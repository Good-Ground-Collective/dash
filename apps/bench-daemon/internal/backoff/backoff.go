// Package backoff is how long the daemon waits between attempts while Dash is
// unreachable, shared by everything that retries against it.
package backoff

import (
	"math/rand/v2"
	"time"
)

const (
	defaultMin = time.Second
	defaultMax = 5 * time.Minute
)

// Delay is the wait after the failures-th failure in a row: it doubles from
// minimum with each failure, is capped at maximum, and is spread by up to half
// so benches don't retry in step. A zero minimum means one second and a zero
// maximum five minutes.
func Delay(failures int, minimum, maximum time.Duration) time.Duration {
	if minimum <= 0 {
		minimum = defaultMin
	}
	if maximum <= 0 {
		maximum = defaultMax
	}

	ceiling := minimum
	for range min(failures-1, 30) {
		ceiling = min(ceiling*2, maximum)
	}
	return time.Duration(float64(ceiling) * (0.5 + rand.Float64()/2))
}
