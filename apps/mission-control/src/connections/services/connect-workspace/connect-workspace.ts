import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import {
  WorkspacePermissionDeniedError,
  WorkspaceSignInRequiredError,
} from '#src/workspaces/errors.ts';
import type { WorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

const connectWorkspacePropsSchema = z.object({
  authorization: z.custom<WorkspaceAuthorization>(),
});

/** The workspace a provider's callback may add a connection to. */
export interface ConnectWorkspace {
  /** `workspaceId`, else the person's active workspace. Null when they are not in it or their role there doesn't hold `connections:manage`. */
  workspaceToConnectIn(props: {
    request: FastifyRequest;
    workspaceId: string | undefined;
  }): Promise<string | null>;
}

export class AuthorizedConnectWorkspace implements ConnectWorkspace {
  private readonly authorization: WorkspaceAuthorization;

  constructor(input: z.input<typeof connectWorkspacePropsSchema>) {
    this.authorization = connectWorkspacePropsSchema.parse(input).authorization;
  }

  async workspaceToConnectIn(props: {
    request: FastifyRequest;
    workspaceId: string | undefined;
  }): Promise<string | null> {
    try {
      const manager = await this.authorization.require({
        ...props,
        permission: 'connections:manage',
      });
      return manager.workspaceId;
    } catch (error) {
      if (
        error instanceof WorkspacePermissionDeniedError ||
        error instanceof WorkspaceSignInRequiredError
      ) {
        return null;
      }
      throw error;
    }
  }
}
