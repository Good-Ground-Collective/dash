import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import {
  WorkspacePermissionDeniedError,
  WorkspaceSignInRequiredError,
} from '#src/workspaces/errors.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';
import type { WorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

const connectWorkspacePropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  authorization: z.custom<WorkspaceAuthorization>(),
});

/** What a person may finish in a workspace when a provider sends them back: any member links their own account, and only those holding `connections:manage` add a connection. */
export interface ConnectWorkspace {
  /** `workspaceId`, else the person's active workspace. Null when they are not in it or their role there doesn't hold `connections:manage`. */
  workspaceToConnectIn(props: {
    request: FastifyRequest;
    workspaceId: string | undefined;
  }): Promise<string | null>;
  /** Whether the person may finish an OAuth callback in the workspace. Any member may link their own account; one that names an installation records it, so it needs `connections:manage`. */
  mayAuthorize(props: {
    request: FastifyRequest;
    workspaceId: string;
    installationId: string | undefined;
  }): Promise<boolean>;
}

export class AuthorizedConnectWorkspace implements ConnectWorkspace {
  private readonly members: SignedInMember;
  private readonly authorization: WorkspaceAuthorization;

  constructor(input: z.input<typeof connectWorkspacePropsSchema>) {
    const props = connectWorkspacePropsSchema.parse(input);
    this.members = new SignedInMember(props);
    this.authorization = props.authorization;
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

  async mayAuthorize(props: {
    request: FastifyRequest;
    workspaceId: string;
    installationId: string | undefined;
  }): Promise<boolean> {
    const { request, workspaceId, installationId } = props;
    const allowed =
      installationId === undefined
        ? await this.members.of(request, { workspaceId })
        : await this.workspaceToConnectIn({ request, workspaceId });
    return allowed !== null;
  }
}
