package standards

// AllowsLocalNetwork reports whether a task's `network` opens the bench and its
// local network. Only the exact word `local` does: an absent or unknown value
// reads as `internet`.
func AllowsLocalNetwork(network *string) bool {
	return network != nil && *network == "local"
}
