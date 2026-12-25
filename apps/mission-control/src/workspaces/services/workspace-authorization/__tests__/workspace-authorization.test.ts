import type { FastifyRequest } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { workspaceRolePermissions } from '#src/workspaces/definitions/workspace-roles/workspace-role-permissions.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { WorkspacesModule } from '#src/workspaces/module.ts';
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

/** A route guarded by the module's authorization, over the auth harness. */
class GuardedRoute {
  readonly accounts = new ServiceAccountHarness();
  private app: ZodFastifyInstance | undefined;

  async start(): Promise<void> {
    const { authorization } = new WorkspacesModule({
      workspaces: this.accounts.workspaces,
      identity: this.accounts.auth.identity,
    });
    this.app = await new HttpServer({
      config: {
        corsOrigins: [harnessWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        {
          plugin: async (app) => {
            app.get('/api/sample', async (incoming) =>
              authorization.require({
                request: incoming,
                permission: 'settings:edit',
              }),
            );
          },
        },
      ],
      carriesNativeCredential: () => false,
    }).build();
  }

  async get(cookie: string): Promise<{ statusCode: number; body: unknown }> {
    const response = await this.app!.inject({
      method: 'GET',
      url: '/api/sample',
      headers: { cookie, origin: harnessWebOrigin },
    });
    return { statusCode: response.statusCode, body: response.json() };
  }

  async stop(): Promise<void> {
    await this.app?.close();
  }
}

describe('a route guarded by a workspace permission', () => {
  const route = new GuardedRoute();

  afterEach(async () => {
    await route.stop();
  });

  it('lets an owner through and refuses a member', async () => {
    await route.start();
    const owner = await route.accounts.signIn();
    const member = await route.accounts.signIn({ email: 'grace@example.com' });

    await expect(route.get(owner)).resolves.toEqual({
      statusCode: 200,
      body: {
        userId: route.accounts.personIdOf({ email: 'ada@example.com' }),
        workspaceId: foundingWorkspaceId,
      },
    });
    await expect(route.get(member)).resolves.toMatchObject({
      statusCode: 403,
      body: { code: 'WORKSPACE_PERMISSION_DENIED' },
    });
  });
});
