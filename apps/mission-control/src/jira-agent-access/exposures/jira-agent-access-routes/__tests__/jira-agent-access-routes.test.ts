import {
  SiteAccessDeniedError,
  SiteCredentialsRejectedError,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  ConnectionsHarness,
  fixedNow,
  graceId,
} from '#src/connections/__tests__/support/connections-harness.ts';
import {
  fakeJiraSite,
  fakeJiraToken,
} from '#src/connections/__tests__/support/jira-site-support.ts';
import { JiraAgentAccessRouteScenes } from '#src/jira-agent-access/__tests__/support/jira-agent-access-route-scenes.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const scenes = new JiraAgentAccessRouteScenes();
const site = { provider: 'jira', site: fakeJiraSite };
const secondToken = 'synthetic-second-token';
const refused = new SiteCredentialsRejectedError(site);

beforeEach(() => {
  ConnectionsHarness.freezeClock();
});

afterEach(async () => {
  vi.useRealTimers();
  await scenes.stop();
});

describe('connecting the Jira app', () => {
  it('connects for a Jira admin, checks the app once and answers the list', async () => {
    const scene = await scenes.installed();
    scene.harness.serviceAccounts.permissions.lacking = ['create-issues'];

    const response = await scene.connect();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      sites: [
        JiraAgentAccessRouteScenes.entry({
          access: 'app',
          working: true,
          app: {
            installed: true,
            connection: JiraAgentAccessRouteScenes.connection({
              missingPermissions: ['create-issues'],
            }),
          },
        }),
      ],
      installUrl: null,
    });
    expect([...scene.appConnections.rows.values()]).toEqual([
      {
        workspaceId: foundingWorkspaceId,
        site: fakeJiraSite,
        cloudId: 'synthetic-cloud',
        connectedBy: adaId,
        connectedAt: fixedNow,
      },
    ]);
  });

  it('refuses a login that is no admin', async () => {
    const scene = await scenes.installed();
    scene.harness.serviceAccounts.permissions.admins.clear();

    const response = await scene.connect();

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      code: 'JIRA_SITE_ADMIN_REQUIRED',
      message: expect.stringContaining('isn’t an admin'),
    });
    expect(scene.appConnections.rows.size).toBe(0);
  });

  it('never uses another member’s connection', async () => {
    const scene = await scenes.withGrace();

    const response = await scene.connect(graceId, foundingWorkspaceId);

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      code: 'JIRA_SITE_ADMIN_REQUIRED',
      message: expect.stringContaining('your own Jira connection'),
    });
  });
});

describe('connecting the Jira app with two connections of one’s own', () => {
  it.each([
    {
      answers: 'one refused and one an admin’s',
      admins: [secondToken],
      refusals: [[fakeJiraToken, refused]] as const,
      status: 200,
      body: {},
    },
    {
      answers: 'one no admin and one unanswered',
      admins: [],
      refusals: [[secondToken, new SiteUnavailableError(site)]] as const,
      status: 502,
      body: { code: 'JIRA_APP_UNAVAILABLE' },
    },
    {
      answers: 'one refused and one no admin',
      admins: [],
      refusals: [[fakeJiraToken, refused]] as const,
      status: 403,
      body: { message: expect.stringContaining('isn’t an admin') },
    },
  ])(
    'answers $status with $answers',
    async ({ admins, refusals, status, body }) => {
      const scene = await scenes.installed();
      await scene.harness.jiraSiteVault.hold({
        userId: adaId,
        workspaceId: foundingWorkspaceId,
        site: fakeJiraSite,
        email: 'ada.second@example.com',
        token: secondToken,
        accountId: 'ada-second',
        accountName: 'Ada',
      });
      const { permissions } = scene.harness.serviceAccounts;
      permissions.admins.clear();
      for (const token of admins) {
        permissions.admins.add(token);
      }
      for (const [token, refusal] of refusals) {
        permissions.refusals.set(token, refusal);
      }

      const response = await scene.connect();

      expect(response.statusCode).toBe(status);
      expect(response.json()).toMatchObject(body);
    },
  );
});

describe('connecting the Jira app when Jira gives no yes or no', () => {
  it.each([
    new SiteCredentialsRejectedError(site),
    new SiteAccessDeniedError(site),
  ])('refuses a login Jira answers with $name', async (refusal) => {
    const scene = await scenes.installed();
    scene.harness.serviceAccounts.permissions.refusals.set(
      fakeJiraToken,
      refusal,
    );

    const response = await scene.connect();

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      message: expect.stringContaining('Jira refused your login'),
    });
  });

  it('answers 502 when Jira gives no answer about the login', async () => {
    const scene = await scenes.installed();
    scene.harness.serviceAccounts.permissions.refusals.set(
      fakeJiraToken,
      new SiteUnavailableError(site),
    );

    const response = await scene.connect();

    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({ code: 'JIRA_APP_UNAVAILABLE' });
  });

  it('answers 502 when the site gives no cloud id', async () => {
    const scene = await scenes.installed();
    scene.harness.serviceAccounts.signIn.locateFailure =
      new SiteUnavailableError(site);

    const response = await scene.connect();

    expect(response.statusCode).toBe(502);
  });
});

describe('connecting the Jira app to a site without what it needs', () => {
  it.each([
    ['nothing is installed', {}, false],
    ['the install has another cloud id', { cloudId: 'another' }, true],
    ['the app was uninstalled', { removedAt: fixedNow }, true],
  ])('answers 404 when %s', async (_title, install, present) => {
    const scene = await scenes.started();
    if (present) {
      await scene.install(install);
    }

    const response = await scene.connect();

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'JIRA_APP_NOT_INSTALLED' });
  });

  it('answers 404 for a site the workspace has not connected', async () => {
    const scene = await scenes.installed();
    scene.removeSite();

    const response = await scene.connect();

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'JIRA_SITE_NOT_FOUND' });
  });
});

describe('connecting the Jira app once allowed', () => {
  it('keeps the connection when the app’s login is refused', async () => {
    const scene = await scenes.installed();
    scene.harness.siteCredentialInspector.failures.set(
      'synthetic-app-login',
      new SiteCredentialsRejectedError(site),
    );

    const response = await scene.connect();

    expect(response.json()).toMatchObject({
      sites: [{ app: { connection: { problem: 'app-broken' } } }],
    });
    expect(scene.appConnections.rows.size).toBe(1);
  });

  it('refreshes who and when on connecting again', async () => {
    const scene = await scenes.withGrace();
    await scene.connect();
    await scene.harness.jiraSiteVault.hold({
      userId: graceId,
      workspaceId: foundingWorkspaceId,
      site: fakeJiraSite,
      email: 'grace@example.com',
      token: fakeJiraToken,
      accountId: 'grace',
      accountName: 'Grace',
    });
    vi.setSystemTime(new Date(fixedNow.getTime() + 60_000));

    await scene.connect(graceId, foundingWorkspaceId);

    expect([...scene.appConnections.rows.values()]).toMatchObject([
      { connectedBy: graceId, connectedAt: new Date() },
    ]);
  });

  it('is rate-limited for each person', async () => {
    const scene = await scenes.installed();
    for (let change = 1; change <= 10; change += 1) {
      await scene.connect();
    }

    const response = await scene.connect();

    expect(response.statusCode).toBe(429);
  });
});

describe('connecting the Jira app without the right to', () => {
  it('is refused to a member who may not manage connections', async () => {
    const scene = await scenes.installed();
    scene.harness.join({
      userId: adaId,
      workspaceId: foundingWorkspaceId,
      role: 'member',
    });

    const statuses = await Promise.all(
      [scene.connect(), scene.disconnect()].map(
        async (response) => (await response).statusCode,
      ),
    );

    expect(statuses).toEqual([403, 403]);
    await expect(scene.listed()).resolves.toHaveLength(1);
  });
});
