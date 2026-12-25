import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { harnessWebOrigin } from '#src/auth/__tests__/support/service-account-harness.ts';
import { MemberProbe } from '#src/workspaces/__tests__/support/member-probe.ts';
import { ServedWorkspaces } from '#src/workspaces/__tests__/support/served-workspaces.ts';
import {
  type MyWorkspaces,
  myWorkspacesSchema,
} from '#src/workspaces/contracts/workspace.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspacePermissionSchema } from '#src/workspaces/definitions/workspace-permissions/workspace-permissions.ts';
import type { ActiveMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

let served: ServedWorkspaces;

beforeEach(async () => {
  served = await ServedWorkspaces.start();
});

afterEach(async () => {
  await served.app.close();
});

class Caller {
  private readonly headers: Record<string, string>;

  constructor(headers: Record<string, string>) {
    this.headers = headers;
  }

  async mine(): Promise<MyWorkspaces> {
    const response = await served.app.inject({
      method: 'GET',
      url: '/api/workspaces/mine',
      headers: this.headers,
    });
    return myWorkspacesSchema.parse(response.json());
  }

  async switchTo(
    workspaceId: string,
  ): Promise<{ statusCode: number; body: string }> {
    return served.app.inject({
      method: 'POST',
      url: '/api/workspaces/active',
      headers: this.headers,
      payload: { workspaceId },
    });
  }

  async member(): Promise<ActiveMember | null> {
    return MemberProbe.ask({
      identity: served.accounts.auth.identity,
      workspaces: served.accounts.workspaces,
      headers: this.headers,
    });
  }

  static browser(cookie: string): Caller {
    return new Caller({ cookie, origin: harnessWebOrigin });
  }

  static async phone(): Promise<Caller> {
    const { token } = await served.accounts.deviceRegistry.issue({
      personId: served.ada.id,
      workspaceId: foundingWorkspaceId,
      name: 'phone',
      platform: 'ios',
    });
    return new Caller({ authorization: `Bearer ${token}` });
  }
}

describe('GET /api/workspaces/mine', () => {
  it('lists the person’s own workspaces and the one they are in', async () => {
    const ada = Caller.browser(served.ada.cookie);

    await expect(ada.mine()).resolves.toEqual({
      workspaces: [
        {
          id: foundingWorkspaceId,
          name: 'Good Ground Collective',
          role: 'owner',
          permissions: workspacePermissionSchema.options,
        },
        {
          id: served.other.id,
          name: 'Analytical Engines',
          role: 'owner',
          permissions: workspacePermissionSchema.options,
        },
      ],
      activeWorkspaceId: foundingWorkspaceId,
    });
  });

  it('gives a member no permissions', async () => {
    const cookie = await served.accounts.signIn({ email: 'alan@example.com' });

    await expect(Caller.browser(cookie).mine()).resolves.toMatchObject({
      workspaces: [
        { id: foundingWorkspaceId, role: 'member', permissions: [] },
      ],
    });
  });

  it('answers 401 without a signed-in person', async () => {
    const response = await served.app.inject({
      method: 'GET',
      url: '/api/workspaces/mine',
    });

    expect(response.statusCode).toBe(401);
  });
});

describe('POST /api/workspaces/active', () => {
  it('moves a web session, and the person sees that workspace’s context', async () => {
    const ada = Caller.browser(served.ada.cookie);

    const switched = await ada.switchTo(served.other.id);

    expect(switched.statusCode).toBe(204);
    await expect(ada.mine()).resolves.toMatchObject({
      activeWorkspaceId: served.other.id,
    });
    await expect(ada.member()).resolves.toEqual({
      userId: served.ada.id,
      workspaceId: served.other.id,
      role: 'owner',
    });
  });

  it('starts the next sign-in in the workspace last switched to', async () => {
    await Caller.browser(served.ada.cookie).switchTo(served.other.id);

    const context = await served.accounts.auth.identity.auth.$context;
    await context.internalAdapter.createSession(served.ada.id);

    expect(served.accounts.tables.session.at(-1)).toMatchObject({
      activeWorkspaceId: served.other.id,
    });
  });

  it('moves a phone on its own, leaving the web session where it was', async () => {
    const phone = await Caller.phone();

    const switched = await phone.switchTo(served.other.id);

    expect(switched.statusCode).toBe(204);
    await expect(phone.member()).resolves.toMatchObject({
      workspaceId: served.other.id,
    });
    await expect(
      Caller.browser(served.ada.cookie).member(),
    ).resolves.toMatchObject({ workspaceId: foundingWorkspaceId });
  });
});

describe('POST /api/workspaces/active, refused', () => {
  it('answers 404 for another person’s workspace and for an id that is none, changing nothing', async () => {
    const ada = Caller.browser(served.ada.cookie);

    for (const id of [served.graces.id, crypto.randomUUID(), 'not-an-id']) {
      const refused = await ada.switchTo(id);
      expect(refused.statusCode).toBe(404);
    }

    await expect(ada.member()).resolves.toMatchObject({
      workspaceId: foundingWorkspaceId,
    });
  });

  it('answers 401 when the caller can’t be switched, recording no use of the workspace', async () => {
    vi.spyOn(
      served.accounts.auth.identity,
      'switchWorkspace',
    ).mockResolvedValue(false);

    const refused = await Caller.browser(served.ada.cookie).switchTo(
      served.other.id,
    );

    expect(refused.statusCode).toBe(401);
    await expect(
      served.accounts.workspaces.membership({
        userId: served.ada.id,
        workspaceId: served.other.id,
      }),
    ).resolves.toMatchObject({ lastUsedAt: null });
  });
});
