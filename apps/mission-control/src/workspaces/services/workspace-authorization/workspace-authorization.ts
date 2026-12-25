import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { WorkspacePermission } from '#src/workspaces/definitions/workspace-permissions/workspace-permissions.ts';
import { workspaceRolePermissions } from '#src/workspaces/definitions/workspace-roles/workspace-role-permissions.ts';
import {
  WorkspacePermissionDeniedError,
  WorkspaceSignInRequiredError,
} from '#src/workspaces/errors.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const workspaceAuthorizationPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

export interface WorkspaceAuthorization {
  /** The person behind the request and the workspace they are acting in, once their role there holds `permission`. Throws `WorkspaceSignInRequiredError` when `SignedInMember` names nobody, and `WorkspacePermissionDeniedError` when the role lacks the permission. */
  require(props: {
    request: FastifyRequest;
    permission: WorkspacePermission;
  }): Promise<Pick<ActiveMember, 'userId' | 'workspaceId'>>;
}

/** Decides by the permissions of the person's role in their active workspace. */
export class RoleBasedWorkspaceAuthorization implements WorkspaceAuthorization {
  private readonly members: SignedInMember;

  constructor(input: z.input<typeof workspaceAuthorizationPropsSchema>) {
    const props = workspaceAuthorizationPropsSchema.parse(input);
    this.members = new SignedInMember(props);
  }

  async require(props: {
    request: FastifyRequest;
    permission: WorkspacePermission;
  }): Promise<Pick<ActiveMember, 'userId' | 'workspaceId'>> {
    const member = await this.members.of(props.request);
    if (member === null) {
      throw new WorkspaceSignInRequiredError();
    }
    const granted = workspaceRolePermissions.permissionsOf(member.role);
    if (!granted.includes(props.permission)) {
      throw new WorkspacePermissionDeniedError();
    }
    return { userId: member.userId, workspaceId: member.workspaceId };
  }
}
