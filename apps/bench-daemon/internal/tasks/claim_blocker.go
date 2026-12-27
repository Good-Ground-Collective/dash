package tasks

import "context"

// ClaimBlocker says whether something about the bench would let a run reach
// past the credentials it is given, or lose them, so that the bench must take no
// tasks. reason is a sentence for the bench's owner that quotes no secret.
type ClaimBlocker interface {
	Blocker(ctx context.Context) (reason string, blocked bool)
}
