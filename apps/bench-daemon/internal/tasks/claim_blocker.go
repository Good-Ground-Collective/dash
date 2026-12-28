package tasks

import "context"

// SandboxRequired says whether a bench with no container runtime takes no
// tasks. It stays false while runs are host processes, which need no runtime.
// Before it is turned on, the uncapped steps of a Dockerfile build, which can
// exhaust the memory of the container VM or the host, have to be settled.
const SandboxRequired = false

// ClaimBlocker says whether something about the bench would let a run reach
// past the credentials it is given or lose them, or could not hold a run at all,
// so that the bench must take no tasks. reason is a sentence for the bench's
// owner that quotes no secret.
type ClaimBlocker interface {
	Blocker(ctx context.Context) (reason string, blocked bool)
}
