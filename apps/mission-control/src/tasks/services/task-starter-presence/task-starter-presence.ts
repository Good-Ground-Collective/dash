import { z } from 'zod';

import { TaskStarterLeftError } from '#src/tasks/errors.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const workspaceTaskStarterPresencePropsSchema = z.object({
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

export interface TaskStarterPresence {
  /**
   * Passes when the work may run again for whoever asks. A run draws on its starter's Claude token,
   * so it rejects with `TaskStarterLeftError` when someone else asks and the starter is no longer a
   * member of the work's workspace.
   */
  require(props: {
    starterUserId: string;
    askingUserId: string;
    workspaceId: string;
  }): Promise<void>;
}

export class WorkspaceTaskStarterPresence implements TaskStarterPresence {
  private readonly workspaces: Pick<WorkspaceRepository, 'membership'>;

  constructor(props: z.input<typeof workspaceTaskStarterPresencePropsSchema>) {
    this.workspaces =
      workspaceTaskStarterPresencePropsSchema.parse(props).workspaces;
  }

  async require(props: {
    starterUserId: string;
    askingUserId: string;
    workspaceId: string;
  }): Promise<void> {
    const { starterUserId, askingUserId, workspaceId } = props;
    if (starterUserId === askingUserId) {
      return;
    }

    const membership = await this.workspaces.membership({
      userId: starterUserId,
      workspaceId,
    });
    if (membership === null) {
      throw new TaskStarterLeftError();
    }
  }
}
