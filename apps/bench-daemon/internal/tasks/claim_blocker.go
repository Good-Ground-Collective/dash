package tasks

import "context"

// SandboxRequired says whether a bench with no container runtime takes no
// tasks. It stays false while runs are host processes, which need no runtime.
const SandboxRequired = false

// ClaimBlocker says whether something about the bench would let a run reach
// past the credentials it is given or lose them, or could not hold a run at all,
// so that the bench must take no tasks. reason is a sentence for the bench's
// owner that quotes no secret.
type ClaimBlocker interface {
	Blocker(ctx context.Context) (reason string, blocked bool)
}
