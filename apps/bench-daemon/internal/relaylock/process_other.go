//go:build !unix

package relaylock

// isAlive cannot tell on this operating system, so no claim counts as held by a live process.
func isAlive(int) bool {
	return false
}
