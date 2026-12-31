package tasks

import (
	"cmp"
	"context"
	"fmt"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backoff"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	codeHostNotSupported = "host_not_supported"
	codeUnknownSandbox   = "unknown_sandbox"
	// codeHostChatEnded ends a chat that was started outside a container and
	// cannot move into one.
	codeHostChatEnded = "host_chat_ended"

	sandboxContainer = "container"
	sandboxHost      = "host"
	// hostSystem is the only system whose tasks may ask to run outside a
	// container.
	hostSystem = "darwin"

	defaultBaseRetry = 30 * time.Second
)

// Boxing is what a Supervisor needs to run each task in a container. A
// Supervisor with none runs every task on this machine, whatever the task asks
// for.
type Boxing struct {
	// OS is the system the daemon runs on, as runtime.GOOS names it.
	OS string
	// StateDir is the daemon's state folder, under which the token folders of
	// boxed runs are kept, in BoxedTokenFolders.
	StateDir   string
	Workspaces BoxedWorkspaces
	Runner     ScriptSource
	Images     BaseImages
	// Cleaner removes what earlier runs of the daemon and finished tasks left
	// on the container engine. Nil removes only what the ledger names, at the
	// start.
	Cleaner Cleaner

	// SweepLimit is how long the clean-up at a start may wait for the engine:
	// once for what an earlier daemon left on it, and once for the chats and
	// states cleared after that. Zero means 30 seconds.
	SweepLimit time.Duration

	// BaseRetry is the first wait before asking for the base image again, which
	// doubles with each try, and the time between looks at whether the engine
	// still holds it. Zero means 30 seconds.
	BaseRetry time.Duration
}

// BoxedWorkspaces makes the folders of boxed tasks. GitWorkspaces is one.
type BoxedWorkspaces interface {
	PrepareBoxed(ctx context.Context, task standards.TaskAssignedV1) (string, error)
	// EndHostWork saves and answers the work of a task that cannot carry on in a
	// container, as a run outside one left it, and answers nil for one that can.
	EndHostWork(ctx context.Context, task standards.TaskAssignedV1, sharedSession bool) (*HostWork, error)
	// HostWorkEnded notes that Dash has taken the result of such a task.
	HostWorkEnded(ctx context.Context, taskID string) error
	// Interrupted answers what became of the work of a task, no chat, that was
	// running when the daemon stopped.
	Interrupted(taskID string) (HostWork, bool)
	// ForgetInterrupted drops what is kept to tell of tasks that Dash no longer
	// says the bench holds.
	ForgetInterrupted(ctx context.Context, held []string) error
	// Author answers who the run's commits are by.
	Author(ctx context.Context, taskID string) GitAuthor
	// Stacked answers the tasks that may have containers or a network.
	Stacked() ([]string, error)
}

// ScriptSource answers the runner program of a boxed task, which needs no Node
// of this machine. runnerbundle.Source is one.
type ScriptSource interface {
	Script(ctx context.Context) (string, error)
}

// BaseImages gets the image boxed tasks run in. sandbox.Builder is one.
type BaseImages interface {
	EnsureBase(ctx context.Context) error
	HoldsBase(ctx context.Context) (bool, error)
	// BaseBlocker says why the bench takes no tasks while the engine does not
	// hold the image.
	BaseBlocker(ctx context.Context) (reason string, blocked bool)
}

// runsBoxed says whether the task's runner goes in a container, or why the task
// cannot run at all. A task that says nothing runs in one.
func (s *Supervisor) runsBoxed(asked *string) (boxed bool, code, message string) {
	switch {
	case s.Boxing == nil:
		return false, "", ""
	case asked == nil || *asked == sandboxContainer:
		return true, "", ""
	case *asked == sandboxHost && s.Boxing.OS == hostSystem:
		return false, "", ""
	case *asked == sandboxHost:
		return false, codeHostNotSupported, "only a bench on macOS runs tasks outside a container"
	}
	return false, codeUnknownSandbox, fmt.Sprintf("this bench does not know the sandbox %q", *asked)
}

// keepBaseImage keeps the base image on the engine until ctx ends. It runs
// beside the polling, since a download takes minutes. An image that goes, as
// when it is removed or the engine is another one, is fetched again.
func (s *Supervisor) keepBaseImage(ctx context.Context) {
	wait := cmp.Or(s.Boxing.BaseRetry, defaultBaseRetry)
	for s.fetchBaseImage(ctx, wait) && s.awaitBaseImageGone(ctx, wait) {
	}
}

// fetchBaseImage asks for the base image until the engine has it, and reports
// false when ctx ends first.
func (s *Supervisor) fetchBaseImage(ctx context.Context, wait time.Duration) bool {
	for attempt := 1; ; attempt++ {
		err := s.Boxing.Images.EnsureBase(ctx)
		if ctx.Err() != nil {
			return false
		}
		if err == nil {
			return true
		}
		if attempt == 1 {
			s.say("could not get the image tasks run in, will try again: %v", err)
		}
		if !sleep(ctx, backoff.Delay(attempt, wait, maxBackoff)) {
			return false
		}
	}
}

// awaitBaseImageGone looks at the engine at intervals of wait until it answers
// that it does not hold the base image, and reports false when ctx ends first.
func (s *Supervisor) awaitBaseImageGone(ctx context.Context, wait time.Duration) bool {
	for sleep(ctx, wait) {
		if held, err := s.Boxing.Images.HoldsBase(ctx); err == nil && !held {
			return true
		}
	}
	return false
}

func (s *Supervisor) sweepLimit() time.Duration {
	if s.Boxing == nil {
		return defaultSweepLimit
	}
	return cmp.Or(s.Boxing.SweepLimit, defaultSweepLimit)
}
