package relaylock

import (
	"time"

	"golang.org/x/sys/unix"
)

// bootTime is when the machine last booted, so a pid file written before then
// is known to name a process that no longer exists.
func bootTime() (time.Time, bool) {
	boot, err := unix.SysctlTimeval("kern.boottime")
	if err != nil {
		return time.Time{}, false
	}
	return time.Unix(boot.Sec, int64(boot.Usec)*1000), true
}
