package tasks

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const stackReleaseLimit = 2 * time.Minute

// Stacks builds the stack a task runs in and takes it away. sandbox.Builder is
// one.
type Stacks interface {
	Build(ctx context.Context, request sandbox.Request) (*sandbox.Stack, error)
	Release(ctx context.Context, stack *sandbox.Stack) error
	// Remove takes away whatever containers and network the task has, and
	// answers nil only when none is left.
	Remove(ctx context.Context, taskID string) error
}

// reusesFolder says whether the task's folder is one kept from an earlier
// claim, which an agent has worked in. A ledger that cannot be read counts as
// one that does.
func (s *Supervisor) reusesFolder(ctx context.Context, taskID string) bool {
	if s.Stacks == nil {
		return false
	}
	kept, err := s.Workspaces.Sessions(ctx)
	if err != nil {
		return true
	}
	return slices.ContainsFunc(kept, func(entry LedgerEntry) bool { return entry.TaskID == taskID && exists(entry.Dir) })
}

// madeFromSavedWork says whether the folder just made for the task holds work
// an agent did in an earlier one, so that it counts as reused. A ledger that
// cannot be read counts as one that says so.
func (s *Supervisor) madeFromSavedWork(ctx context.Context, taskID string) bool {
	if s.Stacks == nil {
		return false
	}
	kept, err := s.Workspaces.Sessions(ctx)
	return err != nil || slices.ContainsFunc(kept, func(entry LedgerEntry) bool { return entry.TaskID == taskID && entry.FromSaved })
}

// ranImage answers the image the ledger says the task's stack last ran in, or
// nothing.
func (s *Supervisor) ranImage(ctx context.Context, taskID string) string {
	kept, err := s.Workspaces.Sessions(ctx)
	if err != nil {
		return ""
	}
	for _, entry := range kept {
		if entry.TaskID == taskID {
			return entry.RanImage
		}
	}
	return ""
}

// buildStack builds the task's stack, and answers none when the Supervisor
// builds none, or boxes its runs and this one is not boxed.
func (s *Supervisor) buildStack(ctx context.Context, task standards.TaskAssignedV1Payload, dir string, reused, boxed bool) (*sandbox.Stack, error) {
	if s.Stacks == nil || (s.Boxing != nil && !boxed) {
		return nil, nil
	}
	request := sandbox.Request{TaskID: task.TaskID, ClaimID: task.ClaimID, Dir: dir, ReusedFolder: reused, Boxed: boxed}
	if boxed {
		request.LocalNetwork = standards.AllowsLocalNetwork(task.Network)
		request.EarlierImage = s.ranImage(ctx, task.TaskID)
	}
	if task.Repository != nil {
		request.Repository = *task.Repository
	}
	return s.Stacks.Build(ctx, request)
}

// releaseStack removes the task's stack, however the task ended.
func (s *Supervisor) releaseStack(ctx context.Context, taskID string, stack *sandbox.Stack) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), stackReleaseLimit)
	defer cancel()

	if err := s.Stacks.Release(ctx, stack); err != nil {
		s.say("task %s: %v", taskID, err)
	}
}

// stackFailure is how a task ends whose stack could not be built.
func stackFailure(err error) (code, message string, cause error) {
	var failure *sandbox.Error
	if errors.As(err, &failure) && failure.Code != "" {
		return failure.Code, failure.Message, err
	}
	return codeRunnerError, "", err
}
