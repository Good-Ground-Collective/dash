import type { FastifyBaseLogger } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const loggingWorkspaceSwitchingPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'switchWorkspace'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'markUsed'>>(),
});

export interface WorkspaceSwitching {
  /** Switches the person to a workspace they have just come into and says whether it did. A failure is logged and not thrown, since their place in the workspace is stored by then. */
  switchTo(props: {
    headers: Headers;
    userId: string;
    workspaceId: string;
    log: FastifyBaseLogger;
  }): Promise<boolean>;
}

export class LoggingWorkspaceSwitching implements WorkspaceSwitching {
  private readonly identity: Pick<Identity, 'switchWorkspace'>;
  private readonly workspaces: Pick<WorkspaceRepository, 'markUsed'>;

  constructor(props: z.input<typeof loggingWorkspaceSwitchingPropsSchema>) {
    const parsed = loggingWorkspaceSwitchingPropsSchema.parse(props);
    this.identity = parsed.identity;
    this.workspaces = parsed.workspaces;
  }

  async switchTo(props: {
    headers: Headers;
    userId: string;
    workspaceId: string;
    log: FastifyBaseLogger;
  }): Promise<boolean> {
    const { headers, userId, workspaceId } = props;
    let switched = false;
    try {
      switched = await this.identity.switchWorkspace({ headers, workspaceId });
      if (switched) {
        await this.workspaces.markUsed({ userId, workspaceId });
      }
    } catch (error) {
      props.log.error(
        { err: error, workspaceId },
        'A membership was stored, but switching to its workspace failed',
      );
    }
    return switched;
  }
}
