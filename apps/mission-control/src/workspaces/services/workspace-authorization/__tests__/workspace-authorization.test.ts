import Fastify, { type FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';

import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { RoleBasedWorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

/** The service over the auth harness, asked about real requests. */
class Authorizations {
  readonly accounts = new ServiceAccountHarness();
  private readonly authorization = new RoleBasedWorkspaceAuthorization({
    identity: this.accounts.auth.identity,
    workspaces: this.accounts.workspaces,
  });

  async requireToManageMembers(
    cookie: string,
  ): ReturnType<RoleBasedWorkspaceAuthorization['require']> {
    return this.authorization.require({
      request: await this.requestWith(cookie),
      permission: 'members:manage',
    });
  }

  private async requestWith(cookie: string): Promise<FastifyRequest> {
    const received: FastifyRequest[] = [];
    const app = Fastify();
    app.get('/', async (request) => {
      received.push(request);
      return {};
    });
    await app.inject({ method: 'GET', url: '/', headers: { cookie } });
    await app.close();
    const [request] = received;
    if (request === undefined) {
      throw new Error('The request never reached the route');
    }
    return request;
  }
}

describe('WorkspaceAuthorization.require', () => {
  it('names the person and their workspace when their role holds the permission', async () => {
    const authorizations = new Authorizations();
    const owner = await authorizations.accounts.signIn();

    await expect(authorizations.requireToManageMembers(owner)).resolves.toEqual(
      {
        userId: authorizations.accounts.personIdOf({
          email: 'ada@example.com',
        }),
        workspaceId: foundingWorkspaceId,
      },
    );
  });

  it('answers 403 when the role lacks the permission', async () => {
    const authorizations = new Authorizations();
    await authorizations.accounts.signIn();
    const member = await authorizations.accounts.signIn({
      email: 'grace@example.com',
    });

    await expect(
      authorizations.requireToManageMembers(member),
    ).rejects.toMatchObject({
      name: 'WorkspacePermissionDeniedError',
      statusCode: 403,
      code: 'WORKSPACE_PERMISSION_DENIED',
    });
  });

  it('answers 401 without a member behind the request', async () => {
    await expect(
      new Authorizations().requireToManageMembers(''),
    ).rejects.toMatchObject({
      name: 'WorkspaceSignInRequiredError',
      statusCode: 401,
    });
  });
});
