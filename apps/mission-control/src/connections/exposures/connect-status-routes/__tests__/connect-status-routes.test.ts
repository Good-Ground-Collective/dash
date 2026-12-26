import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  ConnectionsHarness,
  graceId,
} from '#src/connections/__tests__/support/connections-harness.ts';
import { TwoWorkspaces } from '#src/connections/__tests__/support/workspaces/two-workspaces.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const workspaces = new TwoWorkspaces();
const connectUrl = '/integrations/github/connect?returnTo=/setup/github';

beforeEach(() => {
  ConnectionsHarness.freezeClock();
});

afterEach(async () => {
  await workspaces.stopAll();
  vi.useRealTimers();
});

describe('GET /connect between workspaces', () => {
  it('shows a member of another workspace none of this one’s connections', async () => {
    const harness = await workspaces.harness();
    await TwoWorkspaces.connectInAdas(harness);
    const app = await harness.start();

    const grace = await app.inject({
      url: connectUrl,
      headers: ConnectionsHarness.cookie(graceId),
    });
    const ada = await app.inject({
      url: connectUrl,
      headers: ConnectionsHarness.cookie(adaId),
    });

    expect(grace.json()).toMatchObject({ connections: [] });
    expect(ada.json()).toMatchObject({
      connections: [{ installationId: '42' }],
    });
  });

  it('lets a member read the workspace’s connections', async () => {
    const harness = await workspaces.harness();
    await TwoWorkspaces.connectInAdas(harness);
    harness.join({
      userId: graceId,
      workspaceId: foundingWorkspaceId,
      role: 'member',
    });

    const response = await (
      await harness.start()
    ).inject({
      url: connectUrl,
      headers: ConnectionsHarness.cookie(graceId, foundingWorkspaceId),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      connections: [{ installationId: '42' }],
    });
  });

  it('answers 401 signed out and 409 to a session naming a workspace the person has left', async () => {
    const harness = await workspaces.harness();
    const app = await harness.start();

    const signedOut = await app.inject({ url: connectUrl });
    harness.leave({ userId: adaId, workspaceId: foundingWorkspaceId });
    const left = await app.inject({
      url: connectUrl,
      headers: ConnectionsHarness.cookie(adaId),
    });

    expect([signedOut.statusCode, left.statusCode]).toEqual([401, 409]);
    expect(left.json()).toMatchObject({ code: 'NO_ACTIVE_WORKSPACE' });
  });
});
