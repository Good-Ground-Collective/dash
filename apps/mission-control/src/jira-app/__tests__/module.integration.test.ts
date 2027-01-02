import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';

import { ForgeCaller } from '#src/jira-app/__tests__/support/forge-caller.ts';
import {
  jiraAppTokenSecret,
  ServedJiraApp,
} from '#src/jira-app/__tests__/support/served-jira-app.ts';
import { AesGcmJiraAppLoginSeal } from '#src/jira-app/services/jira-app-login-seal/jira-app-login-seal.ts';

const databaseUrl = inject('databaseUrl');
const forge = new ForgeCaller();
const seal = new AesGcmJiraAppLoginSeal({ tokenSecret: jiraAppTokenSecret });
let served: ServedJiraApp;
/** Long enough before now that a refused login counts. */
const settled = -600;

class Installs {
  static async login(installationId: string): Promise<string | null> {
    const install = await served.install(installationId);
    return install?.sealedLogin
      ? seal.open({ installationId, sealed: install.sealedLogin })
      : null;
  }
}

beforeAll(async () => {
  vi.stubGlobal('fetch', forge.fetch);
  if (databaseUrl !== null) {
    served = await ServedJiraApp.start({
      serverUrl: databaseUrl,
      name: 'dash_test_jira_app',
    });
  }
}, 60_000);

afterAll(async () => {
  await served?.stop();
  vi.unstubAllGlobals();
});

describe.skipIf(databaseUrl === null)('an install of the Jira app', () => {
  it('is kept with its site and its login sealed, and Jira is asked for the account', async () => {
    const login = forge.login(3600);

    const response = await served.post(
      'events',
      forge.headers({ installationId: 'kept', login }),
      '{"eventType":"avi:forge:installed:app"}',
    );
    const inputs = await served.lookups('kept');

    expect(response.statusCode).toBe(204);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(inputs).toEqual([['kept']]);
    expect(await served.install('kept')).toMatchObject({
      cloudId: 'cloud-1',
      site: 'example.atlassian.net',
      environment: 'PRODUCTION',
      appVersion: '1.0.0',
      accountId: 'app-account',
      removedAt: null,
    });
    expect(await Installs.login('kept')).toBe(login);
  });

  it('handles a call sent again a minute later with the same login once', async () => {
    const login = forge.login(3600);
    const installationId = 'retried';
    await served.post(
      'token',
      forge.headers({ installationId, login, issuedIn: -60 }),
    );
    await served.lookups(installationId);
    const first = await served.install(installationId);

    const response = await served.post(
      'token',
      forge.headers({ installationId, login }),
    );
    const inputs = await served.lookups(installationId);

    expect(response.statusCode).toBe(204);
    expect(inputs).toHaveLength(1);
    expect(await served.install(installationId)).toEqual({
      ...first,
      lastCallAt: expect.any(Date),
    });
  });

  it('handles a repeated event once', async () => {
    const login = forge.login(3600);
    const headers = forge.headers({ installationId: 'repeated', login });

    await served.post('events', headers);
    await served.post('events', headers);
    await served.post('token', headers);
    const inputs = await served.lookups('repeated');

    expect(inputs).toHaveLength(1);
    expect(forge.asked.filter((asked) => asked === login)).toHaveLength(1);
  });
});

describe.skipIf(databaseUrl === null)('the Jira app’s later calls', () => {
  it('keeps the newer login when an older one arrives after it', async () => {
    const newer = forge.login(7200);
    const older = forge.login(3600);

    await served.post(
      'token',
      forge.headers({ installationId: 'order', login: newer }),
    );
    await served.post(
      'token',
      forge.headers({ installationId: 'order', login: older }),
    );

    expect(await Installs.login('order')).toBe(newer);
  });

  it('keeps the newest login of calls that arrive at once', async () => {
    const logins = [3600, 7200, 5400, 1800].map((seconds) =>
      forge.login(seconds),
    );

    const responses = await Promise.all(
      logins.map((login) =>
        served.post(
          'events',
          forge.headers({ installationId: 'at-once', login }),
        ),
      ),
    );

    expect(responses.map(({ statusCode }) => statusCode)).toEqual([
      204, 204, 204, 204,
    ]);
    expect(await Installs.login('at-once')).toBe(logins[1]);
  });
});

describe.skipIf(databaseUrl === null)('a verified call’s body', () => {
  it.each([
    ['no body', undefined, 'application/json'],
    ['text that is not JSON', '{"half', 'application/json'],
    ['another media type', 'a=b', 'application/x-www-form-urlencoded'],
    ['a large body', 'x'.repeat(3_000_000), 'text/plain'],
  ])(
    'answers 204 to a verified call with %s',
    async (_title, body, contentType) => {
      const response = await served.post(
        'events',
        {
          ...forge.headers({ installationId: 'bodies' }),
          'content-type': contentType,
        },
        body,
      );

      expect(response.statusCode).toBe(204);
    },
  );
});

describe.skipIf(databaseUrl === null)('a refused call of the app', () => {
  it.each([
    ['no token', () => ({})],
    [
      'another signer',
      () => new ForgeCaller().headers({ installationId: 'refused-call' }),
    ],
    [
      'another app',
      () =>
        forge.headers({
          installationId: 'refused-call',
          appId: 'ari:cloud:ecosystem::app/other',
        }),
    ],
    [
      'another environment',
      () =>
        forge.headers({
          installationId: 'refused-call',
          environment: 'DEVELOPMENT',
        }),
    ],
  ])(
    'gets the one 401 and changes nothing with %s',
    async (_title, headers) => {
      await served.lookups('');
      const before = await served.database.system.execute(
        sql`select * from jira_app_install order by installation_id`,
      );

      const answers = [];
      for (const address of ['events', 'token', 'uninstall'] as const) {
        const response = await served.post(address, headers(), '{}');
        answers.push({
          status: response.statusCode,
          cache: response.headers['cache-control'],
          body: response.json(),
        });
      }
      const after = await served.database.system.execute(
        sql`select * from jira_app_install order by installation_id`,
      );

      expect(answers).toEqual(
        Array.from({ length: 3 }, () => ({
          status: 401,
          cache: 'no-store',
          body: {
            statusCode: 401,
            code: 'JIRA_APP_CALL_REFUSED',
            message: 'This call was not accepted.',
          },
        })),
      );
      expect(after.rows).toEqual(before.rows);
    },
  );
});

describe.skipIf(databaseUrl === null)('an uninstall of the app', () => {
  it('reads nothing of the body an uninstall carries', async () => {
    const installationId = 'uninstall-body';
    await served.post(
      'events',
      forge.headers({
        installationId,
        login: forge.login(3600),
        issuedIn: settled,
      }),
    );

    const response = await served.post(
      'uninstall',
      forge.headers({ installationId, login: forge.login(3600) }),
      JSON.stringify({
        context: { cloudId: 'body-cloud', moduleKey: 'body-module' },
        contextToken: forge.contextToken(),
      }),
    );

    expect(response.statusCode).toBe(204);
    expect(await served.install(installationId)).toMatchObject({
      cloudId: 'cloud-1',
      removedAt: expect.any(Date),
    });
  });
});

describe.skipIf(databaseUrl === null)(
  'what the app’s calls leave behind',
  () => {
    it('has no signed token, login or body in any log line or row', async () => {
      const installationId = 'left-behind';
      const login = forge.login(3600);
      await served.post(
        'events',
        forge.headers({ installationId, login, issuedIn: settled }),
      );
      await served.lookups(installationId);
      await served.post('events', {});
      await served.post(
        'uninstall',
        forge.headers({ installationId, login }),
        JSON.stringify({
          context: { cloudId: 'body-cloud', moduleKey: 'body-module' },
          contextToken: forge.contextToken(),
        }),
      );
      const rows = await served.everyRow();

      expect(forge.issued.length).toBeGreaterThanOrEqual(4);
      expect(rows).toContain('jiraAppAccountLookup');
      expect(served.log.text()).toContain('"reason":"noToken"');
      expect(`${rows}${served.log.text()}`).not.toMatch(
        /body-cloud|body-module/u,
      );
      expect(await served.leaked(forge.issued)).toEqual([]);
    });
  },
);
