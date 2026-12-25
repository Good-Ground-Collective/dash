import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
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
  /** The person behind the request and the workspace they are acting in, or `workspaceId` when it is given, once their role there holds `permission`. Throws `WorkspaceSignInRequiredError` when `SignedInMember` names nobody, and `WorkspacePermissionDeniedError` when the role lacks the permission, or when a signed-in person isn't a member of the given workspace. */
  require(props: {
    request: FastifyRequest;
    permission: WorkspacePermission;
    workspaceId?: string | undefined;
  }): Promise<Pick<ActiveMember, 'userId' | 'workspaceId'>>;
}

/** Decides by the permissions of the person's current role in the workspace asked about. */
export class RoleBasedWorkspaceAuthorization implements WorkspaceAuthorization {
  private readonly members: SignedInMember;
  private readonly person: SignedInPerson;

  constructor(input: z.input<typeof workspaceAuthorizationPropsSchema>) {
    const props = workspaceAuthorizationPropsSchema.parse(input);
    this.members = new SignedInMember(props);
    this.person = new SignedInPerson({ identity: props.identity });
  }

  async require(props: {
    request: FastifyRequest;
    permission: WorkspacePermission;
    workspaceId?: string | undefined;
  }): Promise<Pick<ActiveMember, 'userId' | 'workspaceId'>> {
    const { request, workspaceId } = props;
    const member = await this.members.of(request, { workspaceId });
    if (
      member === null &&
      (workspaceId === undefined || (await this.person.of(request)) === null)
    ) {
      throw new WorkspaceSignInRequiredError();
    }

    if (
      member === null ||
      !workspaceRolePermissions
        .permissionsOf(member.role)
        .includes(props.permission)
    ) {
      throw new WorkspacePermissionDeniedError();
    }

    return { userId: member.userId, workspaceId: member.workspaceId };
  }
}
