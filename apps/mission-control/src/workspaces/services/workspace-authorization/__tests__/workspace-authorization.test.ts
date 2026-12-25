import type { FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';

import { workspaceRolePermissions } from '#src/workspaces/definitions/workspace-roles/workspace-role-permissions.ts';
import type { ActiveMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';
import { RoleBasedWorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

const userId = crypto.randomUUID();
const workspaceId = crypto.randomUUID();

/** Names the same person, or nobody, whatever the request. */
class FixedSignedInMember {
  private readonly member: ActiveMember | null;

  constructor(props: { member: ActiveMember | null }) {
    this.member = props.member;
  }

  async of(): Promise<ActiveMember | null> {
    return this.member;
  }
}

class Authorizations {
  static over(member: ActiveMember | null): RoleBasedWorkspaceAuthorization {
    return new RoleBasedWorkspaceAuthorization({
      member: new FixedSignedInMember({ member }),
      roles: workspaceRolePermissions,
    });
  }
}

/** SAFETY: the fixed member never reads the request. */
const request = {} as FastifyRequest;

describe('WorkspaceAuthorization.require', () => {
  it('names the person and their workspace when their role holds the permission', async () => {
    const authorization = Authorizations.over({
      userId,
      workspaceId,
      role: 'owner',
    });

    await expect(
      authorization.require({ request, permission: 'members:manage' }),
    ).resolves.toEqual({ userId, workspaceId });
  });

  it('answers 403 when the role lacks the permission', async () => {
    const authorization = Authorizations.over({
      userId,
      workspaceId,
      role: 'member',
    });

    await expect(
      authorization.require({ request, permission: 'members:manage' }),
    ).rejects.toMatchObject({
      name: 'WorkspacePermissionDeniedError',
      statusCode: 403,
      code: 'WORKSPACE_PERMISSION_DENIED',
    });
  });

  it('answers 401 without a member behind the request', async () => {
    await expect(
      Authorizations.over(null).require({
        request,
        permission: 'members:manage',
      }),
    ).rejects.toMatchObject({
      name: 'WorkspaceSignInRequiredError',
      statusCode: 401,
    });
  });
});
