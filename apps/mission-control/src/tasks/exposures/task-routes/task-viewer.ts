import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { TasksSignInRequiredError } from '#src/tasks/errors.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  SignedInMember,
  type SignedInViewer,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const taskViewerPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/** The person a task route that stops work answers to, who needs no active workspace to stop their own. */
export class TaskViewer {
  private readonly members: SignedInMember;

  constructor(props: z.input<typeof taskViewerPropsSchema>) {
    this.members = new SignedInMember(taskViewerPropsSchema.parse(props));
  }

  /** Rejects with `TasksSignInRequiredError` without a person's session. */
  async of(
    request: Parameters<SignedInMember['viewerOf']>[0],
  ): Promise<SignedInViewer> {
    const viewer = await this.members.viewerOf(request);
    if (viewer === null) {
      throw new TasksSignInRequiredError();
    }
    return viewer;
  }
}
