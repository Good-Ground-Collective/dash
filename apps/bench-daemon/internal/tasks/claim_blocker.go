package tasks

import "context"

// SandboxRequired says whether each task runs in a container unless it asks for
// the host, so that a bench with no container runtime takes no tasks. The steps
// of a Dockerfile build have no memory, CPU or process cap and can exhaust the
// container VM or the host. The owner accepted that with a time limit on each
// build: https://github.com/Good-Ground-Collective/dash/issues/1554
const SandboxRequired = true

// ClaimBlocker says whether something about the bench would let a run reach
// past the credentials it is given or lose them, or could not hold a run at all,
// so that the bench must take no tasks. reason is a sentence for the bench's
// owner that quotes no secret.
type ClaimBlocker interface {
	Blocker(ctx context.Context) (reason string, blocked bool)
}
