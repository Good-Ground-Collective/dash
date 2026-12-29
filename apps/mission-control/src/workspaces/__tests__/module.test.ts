import { afterEach, describe, expect, it } from 'vitest';

import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import { UnconnectedDatabase } from '#src/platform/exposures/http/__tests__/support/unconnected-database.ts';
import { InviteManagementCases } from '#src/workspaces/__tests__/support/invites/invite-management-cases.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { MembershipCreationCases } from '#src/workspaces/__tests__/support/memberships/membership-creation-cases.ts';
import { MembershipRefusalCases } from '#src/workspaces/__tests__/support/memberships/membership-refusal-cases.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { InMemoryWorkspaceSettingsRepository } from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';
import { WorkspacesModule } from '#src/workspaces/module.ts';
import { DrizzleWorkspaceAdministrationRepository } from '#src/workspaces/repositories/workspace-administration/workspace-administration-repository.ts';
import { InProcessMembershipChanges } from '#src/workspaces/services/membership-changes/membership-changes.ts';

/** A route guarded by the module's authorization, over the auth harness. */
class GuardedRoute {
  readonly accounts = new ServiceAccountHarness();
  private app: ZodFastifyInstance | undefined;

  async start(): Promise<void> {
    const { authorization } = new WorkspacesModule({
      workspaces: this.accounts.workspaces,
      invites: this.accounts.invites,
      identity: this.accounts.auth.identity,
      administration: new DrizzleWorkspaceAdministrationRepository({
        database: new UnconnectedDatabase(),
      }),
      settings: InMemoryWorkspaceSettingsRepository.settings(),
      changes: new InProcessMembershipChanges(),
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

describe('a workspace’s invite links', () => {
  InviteManagementCases.define();
});

MembershipCreationCases.define();
MembershipRefusalCases.define();
