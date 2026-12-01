//go:build unix

package relaylock

import "syscall"

// isAlive sends signal 0, which checks that the process exists without
// touching it. A process another user owns answers EPERM and does not count,
// because it is not a relay of this user.
func isAlive(pid int) bool {
	return syscall.Kill(pid, 0) == nil
}
