import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  ConnectionsHarness,
  graceId,
} from '#src/connections/__tests__/support/connections-harness.ts';
import {
  fakeGuestOrganization,
  fakeGuestToken,
} from '#src/connections/__tests__/support/github-guest/github-guest-support.ts';
import { launchProject } from '#src/connections/__tests__/support/github-project-follow-support.ts';
import {
  fakeJiraEmail,
  fakeJiraSite,
  fakeJiraToken,
} from '#src/connections/__tests__/support/jira-site-support.ts';
import { fakeToken } from '#src/connections/__tests__/support/projects-token-support.ts';
import { TwoWorkspaces } from '#src/connections/__tests__/support/two-workspaces.ts';
import { accountsResponseSchema } from '#src/connections/contracts/connections.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const workspaces = new TwoWorkspaces();
const connectUrl = '/integrations/github/connect?returnTo=/setup/github';
const accountsUrl = '/integrations/github/accounts?returnTo=/setup/github';
const lookupUrl =
  '/integrations/github/accounts/lookup?login=globex&returnTo=/setup/github';

beforeEach(() => {
  ConnectionsHarness.freezeClock();
});

afterEach(async () => {
  await workspaces.stopAll();
  vi.useRealTimers();
});

describe('ConnectionsModule reads between workspaces', () => {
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

  it('shows an installation another workspace holds as connected elsewhere, without its id', async () => {
    const harness = await workspaces.linked();
    const held = await TwoWorkspaces.connectInGraces(harness);

    const response = await (
      await harness.start()
    ).inject({ url: accountsUrl, headers: ConnectionsHarness.cookie(adaId) });

    const answer = accountsResponseSchema.parse(response.json());
    expect(answer).toMatchObject({ status: 'linked' });
    expect(response.json()).toMatchObject({
      accounts: expect.arrayContaining([
        expect.objectContaining({ install: { state: 'elsewhere' } }),
      ]),
    });
    expect(response.body).not.toContain(held.id);
  });

  it.each([connectUrl, accountsUrl, lookupUrl])(
    'answers 401 signed out and to a session naming a workspace the person has left at %s',
    async (url) => {
      const harness = await workspaces.harness();
      const app = await harness.start();

      const signedOut = await app.inject({ url });
      harness.leave({ userId: adaId, workspaceId: foundingWorkspaceId });
      const left = await app.inject({
        url,
        headers: ConnectionsHarness.cookie(adaId),
      });

      expect([signedOut.statusCode, left.statusCode]).toEqual([401, 401]);
    },
  );
});

describe('ConnectionsModule writes by a member', () => {
  /** A harness where Grace is also a plain member of Ada's workspace, which holds acme. */
  async function joined() {
    const harness = await workspaces.harness();
    const acme = await TwoWorkspaces.connectInAdas(harness);
    harness.join({
      userId: graceId,
      workspaceId: foundingWorkspaceId,
      role: 'member',
    });
    return {
      harness,
      app: await harness.start(),
      connectionId: acme.id,
      headers: ConnectionsHarness.cookie(graceId, foundingWorkspaceId),
    };
  }

  it('refuses /connect with 403', async () => {
    const { app, headers } = await joined();

    const response = await app.inject({ url: connectUrl, headers });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      code: 'WORKSPACE_PERMISSION_DENIED',
    });
  });

  it('refuses token and Project follow writes and adding a guest or a site, storing nothing', async () => {
    const { app, harness, connectionId, headers } = await joined();
    const base = `/api/connections/${connectionId}`;

    const responses = await Promise.all([
      app.inject({
        method: 'PUT',
        url: `${base}/projects-token`,
        headers,
        payload: { token: fakeToken },
      }),
      app.inject({
        method: 'DELETE',
        url: `${base}/projects-token`,
        headers,
      }),
      app.inject({
        method: 'POST',
        url: `${base}/github-project-follows`,
        headers,
        payload: launchProject,
      }),
      app.inject({
        method: 'DELETE',
        url: `${base}/github-project-follows/PVT_launch`,
        headers,
      }),
      app.inject({
        method: 'POST',
        url: '/api/github/guests',
        headers,
        payload: {
          organization: fakeGuestOrganization,
          token: fakeGuestToken,
        },
      }),
      app.inject({
        method: 'POST',
        url: '/api/jira/sites',
        headers,
        payload: {
          site: fakeJiraSite,
          email: fakeJiraEmail,
          token: fakeJiraToken,
        },
      }),
    ]);

    expect(responses.map(({ statusCode }) => statusCode)).toEqual(
      Array<number>(6).fill(403),
    );
    expect(harness.projectsTokenRows.rows.size).toBe(0);
    expect(harness.githubProjectFollowRows.rows.size).toBe(0);
    expect(harness.githubGuestRows.rows.size).toBe(0);
    expect(harness.jiraSiteRows.rows.size).toBe(0);
  });

  it('lets them read the workspace’s token status and followed Projects', async () => {
    const { app, connectionId, headers } = await joined();
    const base = `/api/connections/${connectionId}`;

    const token = await app.inject({ url: `${base}/projects-token`, headers });
    const follows = await app.inject({
      url: `${base}/github-project-follows`,
      headers,
    });

    expect([token.statusCode, follows.statusCode]).toEqual([200, 200]);
  });
});
