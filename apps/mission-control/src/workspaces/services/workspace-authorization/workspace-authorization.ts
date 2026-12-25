import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { WorkspacePermission } from '#src/workspaces/definitions/workspace-permissions/workspace-permissions.ts';
import type { WorkspaceRolePermissions } from '#src/workspaces/definitions/workspace-roles/workspace-role-permissions.ts';
import type { WorkspaceRole } from '#src/workspaces/definitions/workspace-roles/workspace-roles.ts';
import {
  WorkspacePermissionDeniedError,
  WorkspaceSignInRequiredError,
} from '#src/workspaces/errors.ts';
import type {
  ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const workspaceAuthorizationPropsSchema = z.object({
  member: z.custom<Pick<SignedInMember, 'of'>>(),
  roles: z.custom<WorkspaceRolePermissions>(),
});

export interface WorkspaceAuthorization {
  /** The person behind the request and the workspace they are acting in, once their role there holds `permission`. Throws `WorkspaceSignInRequiredError` when `SignedInMember` names nobody, and `WorkspacePermissionDeniedError` when the role lacks the permission. */
  require(props: {
    request: FastifyRequest;
    permission: WorkspacePermission;
  }): Promise<Pick<ActiveMember, 'userId' | 'workspaceId'>>;
  /** Whether the role holds the permission, for reads that show or hide rather than refuse. */
  can(props: { role: WorkspaceRole; permission: WorkspacePermission }): boolean;
}

/** Decides by the permissions of the person's role in their active workspace. */
export class RoleBasedWorkspaceAuthorization implements WorkspaceAuthorization {
  private readonly member: Pick<SignedInMember, 'of'>;
  private readonly roles: WorkspaceRolePermissions;

  constructor(input: z.input<typeof workspaceAuthorizationPropsSchema>) {
    const props = workspaceAuthorizationPropsSchema.parse(input);
    this.member = props.member;
    this.roles = props.roles;
  }

  async require(props: {
    request: FastifyRequest;
    permission: WorkspacePermission;
  }): Promise<Pick<ActiveMember, 'userId' | 'workspaceId'>> {
    const member = await this.member.of(props.request);
    if (member === null) {
      throw new WorkspaceSignInRequiredError();
    }
    if (!this.can({ role: member.role, permission: props.permission })) {
      throw new WorkspacePermissionDeniedError();
    }
    return { userId: member.userId, workspaceId: member.workspaceId };
  }

  can(props: {
    role: WorkspaceRole;
    permission: WorkspacePermission;
  }): boolean {
    return this.roles.permissionsOf(props.role).includes(props.permission);
  }
}
