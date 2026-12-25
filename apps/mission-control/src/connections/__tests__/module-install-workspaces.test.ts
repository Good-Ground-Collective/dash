import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  ConnectionsHarness,
  graceWorkspaceId,
} from '#src/connections/__tests__/support/connections-harness.ts';
import { TwoWorkspaces } from '#src/connections/__tests__/support/two-workspaces.ts';
import { organizationLookupResponseSchema } from '#src/connections/contracts/connections.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const workspaces = new TwoWorkspaces();

beforeEach(() => {
  ConnectionsHarness.freezeClock();
});

afterEach(async () => {
  await workspaces.stopAll();
  vi.useRealTimers();
});

/** A harness where Ada has authorized the app and also owns Grace's workspace, with the states `/connect` gave her in her own. */
async function inBoth() {
  const harness = await workspaces.linked();
  harness.join({
    userId: adaId,
    workspaceId: graceWorkspaceId,
    role: 'owner',
  });
  const app = await harness.start();
  const state = await harness.issuedState({
    userId: adaId,
    url: 'installUrl',
  });
  return { harness, app, state };
}

describe('ConnectionsModule install in a second workspace', () => {
  it('is refused as other-workspace and leaves the connection where it was', async () => {
    const harness = await workspaces.linked();
    const held = await TwoWorkspaces.connectInGraces(harness);

    const response = await TwoWorkspaces.install({
      app: await harness.start(),
    });

    expect(TwoWorkspaces.answer(response.headers.location)).toEqual({
      connect: 'error',
      provider: 'github',
      reason: 'other-workspace',
    });
    expect([...harness.connections.owned.values()]).toEqual([held]);
    await expect(
      harness.connections.listOwned({
        provider: 'github',
        workspaceId: foundingWorkspaceId,
      }),
    ).resolves.toEqual([]);
  });
});

describe('ConnectionsModule connect state’s workspace', () => {
  it('records in the workspace the person started from, even after they switch', async () => {
    const { harness, app, state } = await inBoth();

    const response = await TwoWorkspaces.install({
      app,
      state,
      workspaceId: graceWorkspaceId,
    });

    expect(TwoWorkspaces.answer(response.headers.location)).toMatchObject({
      connect: 'installed',
    });
    await expect(
      harness.connections.listOwned({
        provider: 'github',
        workspaceId: foundingWorkspaceId,
      }),
    ).resolves.toMatchObject([{ installationId: '42' }]);
  });

  it.each(['member', null] as const)(
    'refuses once their role there is %s, though the session’s workspace would allow it',
    async (role) => {
      const { harness, app, state } = await inBoth();
      const there = { userId: adaId, workspaceId: foundingWorkspaceId };
      if (role === null) {
        harness.leave(there);
      } else {
        harness.join({ ...there, role });
      }

      const responses = await Promise.all([
        TwoWorkspaces.install({ app, state, workspaceId: graceWorkspaceId }),
        app.inject({
          url: `/integrations/github/setup?setup_action=request&state=${state}`,
          headers: ConnectionsHarness.cookie(adaId, graceWorkspaceId),
        }),
      ]);

      for (const response of responses) {
        expect(TwoWorkspaces.answer(response.headers.location)).toMatchObject({
          connect: 'error',
          reason: 'not-allowed',
        });
      }
      expect(harness.connections.owned.size).toBe(0);
      expect(harness.installRequests.requests.size).toBe(0);
    },
  );
});

describe('ConnectionsModule install without permission', () => {
  it('links no account on a callback for a workspace the person only belongs to', async () => {
    const harness = await workspaces.harness();
    const state = await harness.issuedState({
      userId: adaId,
      url: 'authorizeUrl',
    });
    harness.join({
      userId: adaId,
      workspaceId: foundingWorkspaceId,
      role: 'member',
    });

    const response = await (
      await harness.start()
    ).inject({
      url: `/integrations/github/callback?code=good&state=${state}`,
      headers: ConnectionsHarness.cookie(adaId),
    });

    expect(TwoWorkspaces.answer(response.headers.location)).toMatchObject({
      connect: 'error',
      reason: 'not-allowed',
    });
    expect(harness.linkedAccounts.rows.size).toBe(0);
  });

  it('refuses a session in a workspace the person has left, with no state', async () => {
    const harness = await workspaces.linked();

    const response = await TwoWorkspaces.install({
      app: await harness.start(),
      workspaceId: graceWorkspaceId,
    });

    expect(TwoWorkspaces.answer(response.headers.location)).toMatchObject({
      connect: 'error',
      reason: 'not-allowed',
    });
    expect(harness.connections.owned.size).toBe(0);
  });

  it('records nothing for a state that has expired', async () => {
    const { harness, app, state } = await inBoth();
    vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);

    const response = await TwoWorkspaces.install({ app, state });

    expect(TwoWorkspaces.answer(response.headers.location)).toMatchObject({
      connect: 'error',
      reason: 'state',
    });
    expect(harness.connections.owned.size).toBe(0);
  });
});

describe('ConnectionsModule install requests between workspaces', () => {
  it('shows a request made from one workspace in no other', async () => {
    const harness = await workspaces.linked();
    harness.join({
      userId: adaId,
      workspaceId: graceWorkspaceId,
      role: 'owner',
    });
    harness.flow.visible = [];
    const app = await harness.start();
    const lookUp = async (workspaceId: string) =>
      app.inject({
        url: '/integrations/github/accounts/lookup?login=globex&returnTo=/setup/github',
        headers: ConnectionsHarness.cookie(adaId, workspaceId),
      });
    const lookedUp = organizationLookupResponseSchema.parse(
      (await lookUp(foundingWorkspaceId)).json(),
    );
    const installUrl =
      lookedUp.status === 'found' &&
      lookedUp.entry.install.state === 'requestable'
        ? lookedUp.entry.install.installUrl
        : '';

    await app.inject({
      url: `/integrations/github/setup?setup_action=request&state=${ConnectionsHarness.stateOf(installUrl)}`,
      headers: ConnectionsHarness.cookie(adaId, graceWorkspaceId),
    });

    expect((await lookUp(foundingWorkspaceId)).json()).toMatchObject({
      entry: { install: { state: 'requested' } },
    });
    expect((await lookUp(graceWorkspaceId)).json()).toMatchObject({
      entry: { install: { state: 'requestable' } },
    });
  });
});
