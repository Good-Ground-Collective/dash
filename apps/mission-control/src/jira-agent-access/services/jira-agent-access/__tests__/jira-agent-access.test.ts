import { SignInUnreachableError } from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ConnectionsHarness,
  fixedNow,
  graceId,
  graceWorkspaceId,
} from '#src/connections/__tests__/support/connections-harness.ts';
import { fakeClientSecret } from '#src/connections/__tests__/support/jira-service-accounts/fake-service-account-sign-in.ts';
import { fakeJiraSite } from '#src/connections/__tests__/support/jira-site-support.ts';
import {
  appLoginToken,
  JiraAgentAccessScene,
} from '#src/jira-agent-access/__tests__/support/jira-agent-access-scene.ts';

const running: JiraAgentAccessScene[] = [];
const minute = 60 * 1000;

class Scenes {
  static async started(
    props: { withApp?: boolean } = {},
  ): Promise<JiraAgentAccessScene> {
    const scene = await JiraAgentAccessScene.started(props);
    running.push(scene);
    return scene;
  }

  static async connected(
    install: Parameters<JiraAgentAccessScene['install']>[0] = {},
  ): Promise<JiraAgentAccessScene> {
    const scene = await Scenes.started();
    await scene.install();
    await scene.connect();
    await scene.install(install);
    return scene;
  }

  static later(milliseconds: number): void {
    vi.setSystemTime(new Date(Date.now() + milliseconds));
  }
}

beforeEach(() => {
  ConnectionsHarness.freezeClock();
});

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(running.splice(0).map(async (scene) => scene.stop()));
});

describe('PreferredJiraAgentAccess with a login to give', () => {
  it('gives the app’s login rather than the service account’s', async () => {
    const scene = await Scenes.connected();
    await scene.addServiceAccount();

    await expect(scene.login()).resolves.toEqual({
      login: {
        source: 'app',
        site: fakeJiraSite,
        cloudId: 'synthetic-cloud',
        baseUrl: 'https://api.atlassian.com/ex/jira/synthetic-cloud',
        accessToken: appLoginToken,
        expiresAt: new Date(fixedNow.getTime() + 60 * minute),
      },
    });
  });

  it('gives the service account’s login when no app is connected', async () => {
    const scene = await Scenes.started();
    await scene.install();
    await scene.addServiceAccount();

    await expect(scene.login()).resolves.toMatchObject({
      login: {
        source: 'service-account',
        accessToken: 'synthetic-access-token-1',
      },
    });
  });

  it('gives the service account’s login when the app’s has run out', async () => {
    const scene = await Scenes.connected({ minutesLeft: 9 });
    await scene.addServiceAccount();

    await expect(scene.login()).resolves.toMatchObject({
      login: { source: 'service-account' },
    });
  });

  it('gives the app’s login with exactly 10 minutes left', async () => {
    const scene = await Scenes.connected({ minutesLeft: 10 });

    await expect(scene.login()).resolves.toMatchObject({
      login: { source: 'app' },
    });
  });

  it('refuses the app’s login just under 10 minutes left', async () => {
    const scene = await Scenes.connected({ minutesLeft: 10 });
    Scenes.later(1);

    await expect(scene.login()).resolves.toEqual({
      login: null,
      reason: 'app-login-expired',
    });
  });
});

describe('PreferredJiraAgentAccess finding the app’s install', () => {
  it('gives a login of an install that came back under a new id', async () => {
    const scene = await Scenes.connected({ removedAt: fixedNow });

    await scene.install({ installationId: 'again', installedAt: fixedNow });

    await expect(scene.login()).resolves.toMatchObject({
      login: { source: 'app' },
    });
  });

  it('never gives the login of an install with another cloud id', async () => {
    const scene = await Scenes.connected();
    scene.installs.rows.clear();

    await scene.install({ cloudId: 'another-cloud' });

    await expect(scene.login()).resolves.toEqual({
      login: null,
      reason: 'app-removed',
    });
  });
});

describe('PreferredJiraAgentAccess with two workspaces and one install', () => {
  it('gives each the login only once its own admin connected the app', async () => {
    const scene = await Scenes.connected();
    await scene.graceConnectsSite();

    const before = await scene.login(graceWorkspaceId);
    await scene.connect(graceId);
    const after = await scene.login(graceWorkspaceId);

    expect(before).toEqual({ login: null, reason: 'nothing-connected' });
    expect(after).toMatchObject({ login: { source: 'app' } });
    await expect(scene.login()).resolves.toMatchObject({
      login: { source: 'app' },
    });
    expect(scene.installs.rows.size).toBe(1);
  });
});

describe('PreferredJiraAgentAccess with no login to give', () => {
  it('says the site is not connected, and signs nothing in', async () => {
    const scene = await Scenes.connected();
    await scene.addServiceAccount();
    const { signIn } = scene.harness.serviceAccounts;
    const signedIn = signIn.signedIn.length;
    scene.removeSite();
    Scenes.later(50 * minute);

    await expect(scene.login()).resolves.toEqual({
      login: null,
      reason: 'site-not-connected',
    });
    expect(signIn.signedIn).toHaveLength(signedIn);
  });

  it('says nothing is connected', async () => {
    const scene = await Scenes.started();

    await expect(scene.login()).resolves.toEqual({
      login: null,
      reason: 'nothing-connected',
    });
  });

  it.each([
    { state: 'uninstalled', loginExpiresAt: null, reason: 'app-removed' },
    { state: 'refused', loginExpiresAt: fixedNow, reason: 'app-broken' },
  ])(
    'says $reason for an app that was $state',
    async ({ loginExpiresAt, reason }) => {
      const scene = await Scenes.connected({
        removedAt: fixedNow,
        sealedLogin: null,
        loginExpiresAt,
      });

      await expect(scene.login()).resolves.toEqual({ login: null, reason });
    },
  );
});

describe('PreferredJiraAgentAccess with neither giving a login', () => {
  it('says the app’s login expired when it no longer opens', async () => {
    const scene = await Scenes.connected({ sealedLogin: 'v1.AAAA.AAAA.AAAA' });

    await expect(scene.login()).resolves.toEqual({
      login: null,
      reason: 'app-login-expired',
    });
  });

  it('gives the app’s reason over a broken service account’s', async () => {
    const scene = await Scenes.connected({ minutesLeft: 5 });
    await scene.addServiceAccount();
    scene.harness.serviceAccounts.signIn.secrets.delete(fakeClientSecret);
    Scenes.later(55 * minute);

    await expect(scene.login()).resolves.toEqual({
      login: null,
      reason: 'app-login-expired',
    });
  });

  it('says the service account is broken', async () => {
    const scene = await Scenes.started();
    await scene.addServiceAccount();
    scene.harness.serviceAccounts.signIn.secrets.delete(fakeClientSecret);
    Scenes.later(50 * minute);

    await expect(scene.login()).resolves.toEqual({
      login: null,
      reason: 'service-account-broken',
    });
  });

  it('says the service account’s secret can’t be read', async () => {
    const scene = await Scenes.started();
    await scene.addServiceAccount();
    for (const row of scene.harness.serviceAccounts.rows.rows.values()) {
      row.sealedSecret = 'v1.AAAA.AAAA.AAAA';
    }
    Scenes.later(50 * minute);

    await expect(scene.login()).resolves.toEqual({
      login: null,
      reason: 'service-account-unreadable',
    });
  });

  it('says unavailable over the app’s reason, since trying again can help', async () => {
    const scene = await Scenes.connected({ minutesLeft: 5 });
    await scene.addServiceAccount();
    scene.harness.serviceAccounts.signIn.failure = new SignInUnreachableError({
      provider: 'jira',
    });
    Scenes.later(55 * minute);

    await expect(scene.login()).resolves.toEqual({
      login: null,
      reason: 'unavailable',
    });
  });
});
