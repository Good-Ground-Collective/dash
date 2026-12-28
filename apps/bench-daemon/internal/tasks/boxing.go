package tasks

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backoff"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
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

	messageBaseDownloading = "Downloading the image tasks run in, which takes a few minutes"
	messageBaseFailed      = "The image tasks run in cannot be had yet, trying again"
)

// Boxing is what a Supervisor needs to run each task in a container. A
// Supervisor with none runs every task on this machine, whatever the task asks
// for.
type Boxing struct {
	// OS is the system the daemon runs on, as runtime.GOOS names it.
	OS         string
	Workspaces BoxedWorkspaces
	Runner     ScriptSource
	Images     BaseImages

	// BaseRetry is the first wait before asking for the base image again, which
	// doubles with each try. Zero means 30 seconds.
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

// MessageBaseNotBuilt says why a development build that was given no base
// image takes no tasks.
const MessageBaseNotBuilt = "This development build has no image to run tasks in: set " + sandbox.DevelopmentImageVariable

// baseImage is what is known of the base image: nothing until keepBaseImage has
// it, and why not.
type baseImage struct {
	mu     sync.Mutex
	held   bool
	reason string
}

func (b *baseImage) note(err error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	switch {
	case err == nil:
		b.held, b.reason = true, ""
	case errors.Is(err, sandbox.ErrNoBaseNamed):
		b.reason = MessageBaseNotBuilt
	default:
		b.reason = messageBaseFailed
	}
}

func (b *baseImage) blocker() (reason string, blocked bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	switch {
	case b.held:
		return "", false
	case b.reason != "":
		return b.reason, true
	}
	return messageBaseDownloading, true
}

// keepBaseImage asks for the base image until the engine has it or ctx ends.
// It runs beside the polling, since the first download takes minutes.
func (s *Supervisor) keepBaseImage(ctx context.Context) {
	wait := s.Boxing.BaseRetry
	if wait <= 0 {
		wait = defaultBaseRetry
	}
	for attempt := 1; ; attempt++ {
		err := s.Boxing.Images.EnsureBase(ctx)
		if ctx.Err() != nil {
			return
		}
		s.base.note(err)
		if err == nil {
			return
		}
		if attempt == 1 {
			s.say("could not get the image tasks run in, will try again: %v", err)
		}
		if !sleep(ctx, backoff.Delay(attempt, wait, maxBackoff)) {
			return
		}
	}
}

// removeLeftoverStacks removes the containers and networks an earlier daemon
// left, before anything those containers can still write to is saved or
// removed. They are found by the tasks the ledger names, never by what else the
// engine holds.
func (s *Supervisor) removeLeftoverStacks(ctx context.Context) {
	if s.Boxing == nil || s.Stacks == nil {
		return
	}
	tasks, err := s.Boxing.Workspaces.Stacked()
	if err != nil {
		s.say("could not read which tasks may have containers left: %v", err)
		return
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), stackReleaseLimit)
	defer cancel()

	var removals sync.WaitGroup
	for _, taskID := range tasks {
		removals.Go(func() {
			if err := s.Stacks.Remove(ctx, taskID); err != nil {
				s.say("task %s: remove what the last run left: %v", taskID, err)
			}
		})
	}
	removals.Wait()
}
