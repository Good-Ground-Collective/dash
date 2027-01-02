import { InMemoryIntegrationRegistry } from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ConnectionsHarness,
  fixedNow,
} from '#src/connections/__tests__/support/connections-harness.ts';
import { fakeJiraSite } from '#src/connections/__tests__/support/jira-site-support.ts';
import { InMemoryJiraAppConnectionRepository } from '#src/jira-agent-access/__tests__/support/in-memory-jira-app-connection-repository.ts';
import { JiraAgentAccessRouteScenes } from '#src/jira-agent-access/__tests__/support/jira-agent-access-route-scenes.ts';
import { JiraAgentAccessModule } from '#src/jira-agent-access/module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';

const scenes = new JiraAgentAccessRouteScenes();

beforeEach(() => {
  ConnectionsHarness.freezeClock();
});

afterEach(async () => {
  vi.useRealTimers();
  await scenes.stop();
});

describe('disconnecting the Jira app', () => {
  it('removes the connection and leaves the install as it was', async () => {
    const scene = await scenes.installed();
    await scene.connect();
    const install = await scene.installs.find('install');

    const response = await scene.disconnect();

    expect(response.json()).toEqual({
      sites: [
        JiraAgentAccessRouteScenes.entry({
          app: { installed: true, connection: null },
        }),
      ],
      installUrl: null,
    });
    await expect(scene.installs.find('install')).resolves.toEqual(install);
  });

  it('works for a site no longer connected', async () => {
    const scene = await scenes.installed();
    await scene.connect();
    scene.removeSite();

    const response = await scene.disconnect();

    expect(response.json()).toEqual({ sites: [], installUrl: null });
  });

  it('answers 404 with no app connected', async () => {
    const scene = await scenes.installed();

    const response = await scene.disconnect();

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'JIRA_APP_NOT_CONNECTED' });
  });
});

describe('the list of Jira sites', () => {
  it('shows a site with neither', async () => {
    const scene = await scenes.started();

    await expect(scene.listed()).resolves.toEqual([
      JiraAgentAccessRouteScenes.entry({}),
    ]);
  });

  it('shows an install not connected yet', async () => {
    const scene = await scenes.installed();

    await expect(scene.listed()).resolves.toEqual([
      JiraAgentAccessRouteScenes.entry({
        app: { installed: true, connection: null },
      }),
    ]);
  });

  it('shows a working service account beside an app that is broken', async () => {
    const scene = await scenes.installed();
    await scene.connect();
    await scene.addServiceAccount();
    await scene.install({
      removedAt: fixedNow,
      sealedLogin: null,
    });

    await expect(scene.listed()).resolves.toMatchObject([
      {
        access: 'service-account',
        working: true,
        app: { installed: false, connection: { problem: 'app-broken' } },
        serviceAccount: { accountName: 'Dash Bot', broken: null },
      },
    ]);
  });

  it('shows the app first when neither works', async () => {
    const scene = await scenes.installed();
    await scene.connect();
    await scene.addServiceAccount();
    await scene.install({ minutesLeft: 1 });
    for (const row of scene.harness.serviceAccounts.rows.rows.values()) {
      row.broken = { since: fixedNow, reason: 'no-site-access' };
    }

    await expect(scene.listed()).resolves.toMatchObject([
      {
        access: 'app',
        working: false,
        app: { connection: { problem: 'app-login-expired' } },
      },
    ]);
  });
});

describe('the list of Jira sites and what it counts', () => {
  it('answers the link that installs the app, after a change too', async () => {
    const installUrl = 'https://developer.atlassian.com/console/install/abc';
    const scene = await scenes.started({ installUrl });
    await scene.install();

    const connected = await scene.connect();
    const listed = await scene.call({ method: 'GET' });

    expect(connected.json()).toMatchObject({ installUrl });
    expect(listed.json()).toMatchObject({ installUrl });
  });

  it('shows an install of another cloud id as installed with no connection', async () => {
    const scene = await scenes.started();
    await scene.install({ cloudId: 'another' });

    await expect(scene.listed()).resolves.toEqual([
      JiraAgentAccessRouteScenes.entry({
        app: { installed: true, connection: null },
      }),
    ]);
  });

  it('shows a service account whose secret no longer opens as not working', async () => {
    const scene = await scenes.started();
    await scene.addServiceAccount();
    for (const row of scene.harness.serviceAccounts.rows.rows.values()) {
      row.sealedSecret = 'unreadable';
    }

    await expect(scene.listed()).resolves.toMatchObject([
      {
        access: 'service-account',
        working: false,
        serviceAccount: { broken: null },
      },
    ]);
  });
});

describe('the list of Jira sites and what it leaves out', () => {
  it('shows what is stored for a site no longer connected, as not working', async () => {
    const scene = await scenes.installed();
    await scene.connect();
    await scene.addServiceAccount();
    scene.removeSite();

    await expect(scene.listed()).resolves.toMatchObject([
      {
        site: fakeJiraSite,
        siteConnected: false,
        access: 'app',
        working: false,
        app: { installed: true },
        serviceAccount: { accountName: 'Dash Bot' },
      },
    ]);
  });

  it('holds no cloud id, account id, secret or login', async () => {
    const scene = await scenes.installed();
    await scene.connect();
    await scene.addServiceAccount();

    const { body } = await scene.call({ method: 'GET' });

    expect(body).not.toMatch(
      /synthetic-cloud|synthetic-app-login|synthetic-access-token|synthetic-client-secret|"bot"/u,
    );
  });

  it('still shows the service account without the app’s id', async () => {
    const scene = await scenes.started({ withApp: false });
    await scene.addServiceAccount();

    await expect(scene.listed()).resolves.toMatchObject([
      { access: 'service-account', working: true, app: { installed: false } },
    ]);
  });
});

describe('JiraAgentAccessModule without the Jira token secret', () => {
  it('has no access and no route', async () => {
    const module = new JiraAgentAccessModule({
      ...new ConnectionsHarness().guards,
      registry: new InMemoryIntegrationRegistry({ integrations: [] }),
      sites: null,
      serviceAccounts: null,
      serviceAccountLogins: null,
      appConnections: new InMemoryJiraAppConnectionRepository(),
      appSites: null,
      installUrl: null,
    });
    const app = await new HttpServer({
      config: { corsOrigins: [], environment: 'test', logLevel: 'silent' },
      modules: [module],
    }).build();

    const response = await app.inject({ url: '/api/jira/agent-access' });
    await app.close();

    expect(module.access).toBeNull();
    expect(response.statusCode).toBe(404);
  });
});
