package tasks

import (
	"context"
	"errors"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// boxClaim is what the ledger and Dash say of a claimed task that runs in a
// container: whether its session is in the bench-wide state folders, and whether
// the state its resume needs is gone.
type boxClaim struct {
	sharedSession bool
	lostState     bool
}

// prepareBoxed makes what the runner of a boxed task needs, stopping at the
// first failure. Nothing of this machine's toolchain or Claude Code is used:
// only the state folders are taken from the bench's environment, which it
// answers even with the error that a tool of this machine is missing. A task
// that was run outside a container gets no further than the saving of its work,
// which needs no credentials.
func (s *Supervisor) prepareBoxed(ctx context.Context, assigned standards.TaskAssignedV1, claim boxClaim) preparation {
	prepared := preparation{holdsFolder: assigned.Payload.Kind == chatKind}

	host, _ := s.Env.Environment(ctx)
	prepared.environment = Environment{AgenticStateDir: host.AgenticStateDir, DashStateDir: host.DashStateDir}

	if reason, blocked := s.gitBlocker(ctx); blocked {
		prepared.code, prepared.message, prepared.err = codeToolchain, reason, errGitUnusable
		return prepared
	}
	if ctx.Err() != nil {
		prepared.err = ctx.Err()
		return prepared
	}

	hostWork, err := s.Boxing.Workspaces.EndHostWork(ctx, assigned, claim.sharedSession)
	switch {
	case ctx.Err() != nil:
		prepared.err = ctx.Err()
		return prepared
	case err != nil:
		prepared.code, prepared.err = codeRunnerError, err
		return prepared
	case hostWork != nil:
		prepared.hostWork, prepared.holdsFolder = hostWork, false
		return prepared
	case claim.lostState:
		prepared.code, prepared.err = codeChatStateLost, errors.New(messageChatStateLost)
		return prepared
	}

	prepared.identity, err = s.fetchIdentity(ctx, assigned.Payload)
	if err != nil {
		prepared.code, prepared.err = codeCredentials, err
		return prepared
	}

	reused := s.reusesFolder(ctx, assigned.Payload.TaskID)
	prepared.dir, err = s.Boxing.Workspaces.PrepareBoxed(ctx, assigned)
	if err != nil {
		prepared.code, prepared.err = codeRunnerError, err
		if errors.Is(err, ErrNoClone) {
			prepared.code = codeNoClone
			prepared.message = noCloneMessage(assigned.Payload.Repository)
		}
		return prepared
	}
	prepared.holdsFolder = true
	reused = reused || s.madeFromSavedWork(ctx, assigned.Payload.TaskID)

	prepared.stack, err = s.buildStack(ctx, assigned.Payload, prepared.dir, reused, true)
	if err != nil {
		prepared.code, prepared.message, prepared.err = stackFailure(err)
		return prepared
	}
	if prepared.stack != nil && prepared.stack.KeptImage {
		s.say("task %s: its Dockerfile was not built, as an agent has worked in the folder; it runs in the image of its earlier run", assigned.Payload.TaskID)
	}

	prepared.script, err = s.Boxing.Runner.Script(ctx)
	if err != nil {
		prepared.code, prepared.err = codeRunnerError, err
		return prepared
	}

	prepared.author = s.Boxing.Workspaces.Author(ctx, assigned.Payload.TaskID)

	identity := prepared.identity
	switch {
	case identity.work == dash.WorkAgent:
		identity.agent = boxedAgent(*assigned.Payload.AgentID, identity.credentials)
		s.say("task %s: only the image's plugins are loaded in a container", assigned.Payload.TaskID)
	case identity.credentials.Restricted:
		identity.restriction = boxedRestriction()
	}
	return prepared
}
