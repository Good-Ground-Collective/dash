import {
  SignInAnswerUnexpectedError,
  SignInTimedOutError,
  SiteAccessDeniedError,
  SiteCredentialsRejectedError,
  SiteNotFoundError,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  ConnectionsHarness,
  graceId,
} from '#src/connections/__tests__/support/connections-harness.ts';
import {
  fakeClientId,
  fakeClientSecret,
} from '#src/connections/__tests__/support/jira-service-accounts/fake-service-account-sign-in.ts';
import { JiraServiceAccountScene } from '#src/connections/__tests__/support/jira-service-accounts/jira-service-account-scene.ts';
import { CapturedLog } from '#src/platform/exposures/http/__tests__/support/captured-log.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const running: ConnectionsHarness[] = [];
const unconnectedUrl =
  '/api/jira/agent-access/other-synthetic.atlassian.net/service-account';

class Scenes {
  static async started(
    harness = new ConnectionsHarness(),
  ): Promise<JiraServiceAccountScene> {
    running.push(harness);
    return JiraServiceAccountScene.connected(harness);
  }
}

beforeEach(() => {
  ConnectionsHarness.freezeClock();
});

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(running.splice(0).map(async (harness) => harness.stop()));
});

describe('jira service account routes adding', () => {
  it('keep a checked account, showing its name and what it lacks', async () => {
    const scene = await Scenes.started();
    scene.harness.serviceAccounts.permissions.lacking = ['modify-reporter'];

    const added = await scene.add();
    const read = await scene.call({ method: 'GET' });

    const account = {
      clientId: fakeClientId,
      accountName: 'Dash Bot',
      missingPermissions: ['modify-reporter'],
      checkedAt: '2026-11-26T12:00:00.000Z',
      addedAt: '2026-11-26T12:00:00.000Z',
      broken: null,
    };
    expect(added.statusCode).toBe(200);
    expect(added.json()).toEqual({ account });
    expect(read.json()).toEqual({ account });
    expect(added.body + read.body).not.toContain(fakeClientSecret);
    expect(added.body + read.body).not.toContain('synthetic-access-token');
  });

  it('keep the secret and the login only sealed', async () => {
    const scene = await Scenes.started();

    await scene.add();

    const stored = JSON.stringify([
      ...scene.harness.serviceAccounts.rows.rows.values(),
    ]);
    expect(stored).toContain('v1.');
    expect(stored).not.toContain(fakeClientSecret);
    expect(stored).not.toContain('synthetic-access-token');
  });

  it('refuse an account that cannot sign in, and keep nothing', async () => {
    const scene = await Scenes.started();

    const response = await scene.add('synthetic-wrong-secret');

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      code: 'JIRA_SERVICE_ACCOUNT_REFUSED',
      message: 'Atlassian refused that client ID and secret.',
    });
    expect(response.body).not.toContain('synthetic-wrong-secret');
    expect(scene.harness.serviceAccounts.rows.rows.size).toBe(0);
  });
});

describe('jira service account routes refusing an account', () => {
  it.each([
    { refusal: 'rejected login', error: SiteCredentialsRejectedError },
    { refusal: 'denied access', error: SiteAccessDeniedError },
    { refusal: 'site not found', error: SiteNotFoundError },
  ])(
    'refuse an account that cannot reach the site, told by a $refusal',
    async ({ error }) => {
      const scene = await Scenes.started();
      scene.harness.serviceAccounts.permissions.failure = new error({
        provider: 'jira',
        site: 'x',
      });

      const response = await scene.add();

      expect(response.statusCode).toBe(422);
      expect(response.json<{ message: string }>().message).toContain(
        'can’t reach the site',
      );
      expect(scene.harness.serviceAccounts.rows.rows.size).toBe(0);
    },
  );
});

describe('jira service account routes adding while Atlassian gives no usable answer', () => {
  it.each([
    {
      step: 'the cloud id lookup',
      arrange: (scene: JiraServiceAccountScene) => {
        scene.harness.serviceAccounts.signIn.locateFailure =
          new SiteUnavailableError({ provider: 'jira', site: 'x' });
      },
    },
    {
      step: 'a slow sign-in',
      arrange: (scene: JiraServiceAccountScene) => {
        scene.harness.serviceAccounts.signIn.failure = new SignInTimedOutError({
          provider: 'jira',
        });
      },
    },
    {
      step: 'an unexpected sign-in answer',
      arrange: (scene: JiraServiceAccountScene) => {
        scene.harness.serviceAccounts.signIn.failure =
          new SignInAnswerUnexpectedError({ provider: 'jira', status: 429 });
      },
    },
    {
      step: 'the permission read',
      arrange: (scene: JiraServiceAccountScene) => {
        scene.harness.serviceAccounts.permissions.failure =
          new SiteUnavailableError({ provider: 'jira', site: 'x' });
      },
    },
  ])('answer 502 and keep nothing after $step fails', async ({ arrange }) => {
    const scene = await Scenes.started();
    arrange(scene);

    const response = await scene.add();

    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({
      code: 'JIRA_SERVICE_ACCOUNT_UNAVAILABLE',
    });
    expect(scene.harness.serviceAccounts.rows.rows.size).toBe(0);
  });
});

describe('jira service account routes access', () => {
  it('let a member without the permission only read', async () => {
    const scene = await Scenes.started();
    await scene.add();
    scene.harness.join({
      userId: graceId,
      workspaceId: foundingWorkspaceId,
      role: 'member',
    });
    const app = await scene.harness.start();
    const headers = ConnectionsHarness.cookie(graceId, foundingWorkspaceId);
    const url = JiraServiceAccountScene.URL;
    const payload = {
      clientId: fakeClientId,
      clientSecret: fakeClientSecret,
    };

    const read = await app.inject({ url, headers });
    const changes = await Promise.all([
      app.inject({ method: 'PUT', url, headers, payload }),
      app.inject({ method: 'POST', url: `${url}/check`, headers }),
      app.inject({ method: 'DELETE', url, headers }),
    ]);

    expect(read.json()).toMatchObject({
      account: { accountName: 'Dash Bot' },
    });
    expect(changes.map(({ statusCode }) => statusCode)).toEqual([
      403, 403, 403,
    ]);
    expect(scene.harness.serviceAccounts.rows.rows.size).toBe(1);
  });

  it('need a signed-in person', async () => {
    const scene = await Scenes.started();
    const app = await scene.harness.start();

    const response = await app.inject({ url: JiraServiceAccountScene.URL });

    expect(response.statusCode).toBe(401);
  });
});

describe('jira service account routes for a site that is not there', () => {
  it('answer 404 to another workspace for the site', async () => {
    const scene = await Scenes.started();
    await scene.add();

    const responses = await Promise.all([
      scene.call({ method: 'GET', userId: graceId }),
      scene.call({ method: 'DELETE', userId: graceId }),
    ]);

    expect(responses.map(({ statusCode }) => statusCode)).toEqual([404, 404]);
    expect(scene.harness.serviceAccounts.rows.rows.size).toBe(1);
  });

  it.each([
    { method: 'GET' as const, path: '' },
    { method: 'PUT' as const, path: '' },
    { method: 'POST' as const, path: '/check' },
    { method: 'DELETE' as const, path: '' },
  ])(
    'answer 404 to $method$path for a site that is not connected',
    async ({ method, path }) => {
      const scene = await Scenes.started();

      const payload =
        method === 'PUT'
          ? { clientId: fakeClientId, clientSecret: fakeClientSecret }
          : undefined;

      const response = await scene.call({
        method,
        path,
        url: unconnectedUrl,
        payload,
      });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ code: 'JIRA_SITE_NOT_FOUND' });
      expect(scene.harness.serviceAccounts.signIn.signedIn).toEqual([]);
    },
  );

  it('remove an account, also after its site is removed', async () => {
    const scene = await Scenes.started();
    await scene.add();
    scene.harness.jiraSiteRows.rows.clear();

    const read = await scene.call({ method: 'GET' });
    const removed = await scene.call({ method: 'DELETE' });

    expect(read.json()).toMatchObject({
      account: { accountName: 'Dash Bot' },
    });
    expect(removed.json()).toEqual({ account: null });
    expect(scene.harness.serviceAccounts.rows.rows.size).toBe(0);
  });
});

describe('jira service account routes secrets', () => {
  it('keep the secret and the logins out of the log and every answer', async () => {
    const harness = new ConnectionsHarness({ logLevel: 'info' });
    const scene = await Scenes.started(harness);
    const log = new CapturedLog();
    log.attach(await harness.start());
    const { signIn } = harness.serviceAccounts;

    const answers = [await scene.add()];
    signIn.failure = new SignInTimedOutError({ provider: 'jira' });
    answers.push(await scene.add(), await scene.check());
    signIn.failure = null;
    signIn.secrets.delete(fakeClientSecret);
    answers.push(await scene.add(), await scene.check());
    answers.push(
      await scene.call({
        method: 'PUT',
        payload: { clientId: fakeClientId, clientSecret: 'spaced secret' },
      }),
    );

    const told = log.text() + answers.map(({ body }) => body).join('');
    expect(answers.map(({ statusCode }) => statusCode)).toEqual([
      200, 502, 502, 422, 200, 400,
    ]);
    expect(log.text()).toContain('/service-account');
    expect(told).not.toContain(fakeClientSecret);
    expect(told).not.toContain('synthetic-access-token');
    expect(told).not.toContain('spaced secret');
  });

  it('limit how often one person changes service accounts', async () => {
    const scene = await Scenes.started();

    const statuses: number[] = [];
    for (let attempt = 0; attempt < 11; attempt += 1) {
      statuses.push((await scene.add()).statusCode);
    }

    expect(statuses.at(-1)).toBe(429);
    expect(
      (await scene.call({ method: 'GET', userId: adaId })).statusCode,
    ).toBe(200);
  });
});
