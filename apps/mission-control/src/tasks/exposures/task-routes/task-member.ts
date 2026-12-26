import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { TaskRequester } from '#src/tasks/contracts/task-requester.ts';
import { TasksSignInRequiredError } from '#src/tasks/errors.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const taskMemberPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/** The person a task route answers to, in their active workspace, for routes over a workspace's tasks. */
export class TaskMember {
  private readonly members: SignedInMember;

  constructor(props: z.input<typeof taskMemberPropsSchema>) {
    this.members = new SignedInMember(taskMemberPropsSchema.parse(props));
  }

  /** Rejects with `TasksSignInRequiredError` without a person's session, and with `ActiveWorkspaceRequiredError` when they aren't in their active workspace. */
  async of(
    request: Parameters<SignedInMember['inActiveWorkspace']>[0],
  ): Promise<TaskRequester> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new TasksSignInRequiredError();
    }
    return { ownerUserId: member.userId, workspaceId: member.workspaceId };
  }
}
