import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignInRequiredError } from '#src/connections/errors.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';
import type { WorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

const connectionAccessPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  authorization: z.custom<WorkspaceAuthorization>(),
});

/** Who may use the active workspace's connections: every member reads them, and only those holding `connections:manage` change them. */
export interface ConnectionAccess {
  /** The signed-in person in their active workspace. Throws `SignInRequiredError` when signed out or for a service principal, and `ActiveWorkspaceRequiredError` when their session names no workspace they are in. */
  reader(request: FastifyRequest): Promise<ActiveMember>;
  /** The person, once their role in their active workspace holds `connections:manage`. Refuses as `reader` does, and throws `WorkspacePermissionDeniedError` when the role lacks it. */
  manager(
    request: FastifyRequest,
  ): Promise<Pick<ActiveMember, 'userId' | 'workspaceId'>>;
}

export class WorkspaceConnectionAccess implements ConnectionAccess {
  private readonly members: SignedInMember;
  private readonly authorization: WorkspaceAuthorization;

  constructor(input: z.input<typeof connectionAccessPropsSchema>) {
    const props = connectionAccessPropsSchema.parse(input);
    this.members = new SignedInMember(props);
    this.authorization = props.authorization;
  }

  async reader(request: FastifyRequest): Promise<ActiveMember> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new SignInRequiredError();
    }
    return member;
  }

  async manager(
    request: FastifyRequest,
  ): Promise<Pick<ActiveMember, 'userId' | 'workspaceId'>> {
    await this.reader(request);
    return this.authorization.require({
      request,
      permission: 'connections:manage',
    });
  }
}
