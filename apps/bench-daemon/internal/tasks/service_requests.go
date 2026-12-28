package tasks

import (
	"cmp"
	"context"
	"slices"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runscope"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/servicerequests"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// serveServiceRequests answers the services the run's agent asks for, until the
// handler is stopped. Every run has one, so that a run with no stack is refused
// at once. A run in a container needs nothing more here than its stack and state
// folders of its own. Of a run marked as boxed, only the folders of the sessions
// bound to it are served.
//
// A chat that uses the bench-wide mailbox shares it with other sessions, so
// only its own session's folder is looked at, and it is refused as a run with
// no stack. It answers nil, which does nothing, when there is nothing to look
// at or the mailbox cannot be opened.
func (t *taskRun) serveServiceRequests(ctx context.Context, mailboxRoot string, stack *sandbox.Stack) *servicerequests.Handler {
	supervisor, taskID := t.supervisor, t.assigned.TaskID
	options := servicerequests.Options{
		Root:    mailboxRoot,
		Allowed: sandbox.Catalog(),
		Log: func(format string, args ...any) {
			supervisor.say("task %s: "+format, append([]any{taskID}, args...)...)
		},
	}
	if t.stateRoots != nil {
		options.Scope = func() (runscope.Scope, error) { return supervisor.States.Scope(taskID) }
	}
	switch {
	case t.stateRoots == nil:
		session := cmp.Or(t.sessionID, t.recordedSession)
		if session == "" {
			return nil
		}
		options.Session = standards.SessionStem(session)
	case stack != nil:
		options.Services = stack
		options.Allowed = slices.Concat(stack.Default, stack.Optional, options.Allowed)
	}

	mailbox, err := t.openMailbox(mailboxRoot)
	if err != nil {
		supervisor.say("task %s: requests for services will not be answered: %v", taskID, err)
		return nil
	}
	options.Mailbox = mailbox
	return servicerequests.Start(ctx, options)
}

// openMailbox opens the mailbox root the runner is given. Under the run's own
// state folder, which the run can write to, no link is followed to it.
func (t *taskRun) openMailbox(mailboxRoot string) (*files.Confined, error) {
	if t.stateRoots == nil {
		return files.OpenConfined(mailboxRoot)
	}
	run, err := files.OpenConfined(t.stateRoots.Dir)
	if err != nil {
		return nil, err
	}
	defer func() { _ = run.Close() }()
	return run.OpenSubfolder(mailboxRoot)
}
