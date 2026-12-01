//go:build !darwin && !linux

package relaylock

import "time"

// bootTime is unknown on this operating system, so no pid file is dismissed as older than the boot.
func bootTime() (time.Time, bool) {
	return time.Time{}, false
}
