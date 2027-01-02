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
      name: 'dash_test_jira_app_removals',
    });
  }
}, 60_000);

afterAll(async () => {
  await served?.stop();
  vi.unstubAllGlobals();
});

describe.skipIf(databaseUrl === null)('a removed install of the app', () => {
  it('stays removed after an uninstall until an install sent later brings a newer login', async () => {
    const first = forge.login(3600);
    const installationId = 'uninstalled';
    await served.post(
      'events',
      forge.headers({ installationId, login: first, issuedIn: settled }),
    );

    await served.post(
      'uninstall',
      forge.headers({ installationId, login: first, issuedIn: -120 }),
    );
    await served.post(
      'events',
      forge.headers({
        installationId,
        login: forge.login(5400),
        issuedIn: -90,
      }),
    );
    const removed = await served.install(installationId);
    const again = forge.login(7200);
    await served.post(
      'events',
      forge.headers({ installationId, login: again }),
    );

    expect(removed).toMatchObject({
      sealedLogin: null,
      loginExpiresAt: null,
      removedAt: expect.any(Date),
    });
    expect(await served.install(installationId)).toMatchObject({
      removedAt: null,
    });
    expect(await Installs.login(installationId)).toBe(again);
  });

  it('keeps nothing of an uninstall for an install never seen', async () => {
    const response = await served.post(
      'uninstall',
      forge.headers({ installationId: 'unseen', login: forge.login(3600) }),
    );

    expect(response.statusCode).toBe(204);
    expect(await served.install('unseen')).toBeNull();
  });
});

describe.skipIf(databaseUrl === null)('a login Jira refuses', () => {
  it('removes the install, and only a newer login brings it back', async () => {
    const refused = forge.login(3600);
    const installationId = 'refused';
    forge.answers.set(refused, 401);

    await served.post(
      'events',
      forge.headers({ installationId, login: refused, issuedIn: settled }),
    );
    await served.lookups(installationId);
    const removed = await served.install(installationId);
    await served.post(
      'token',
      forge.headers({ installationId, login: refused, issuedIn: 90 }),
    );
    const stillRemoved = await served.install(installationId);
    await served.post(
      'token',
      forge.headers({
        installationId,
        login: forge.login(7200),
        issuedIn: 90,
      }),
    );

    expect(removed).toMatchObject({
      sealedLogin: null,
      removedAt: expect.any(Date),
    });
    expect(stillRemoved?.removedAt).toEqual(removed?.removedAt);
    expect(await served.install(installationId)).toMatchObject({
      removedAt: null,
    });
  });
});

describe.skipIf(databaseUrl === null)('what removals leave behind', () => {
  it('has no signed token and no login in any log line or row', async () => {
    const installationId = 'left-behind';
    const refused = forge.login(3600);
    forge.answers.set(refused, 401);
    await served.post(
      'events',
      forge.headers({ installationId, login: refused, issuedIn: settled }),
    );
    await served.lookups(installationId);
    await served.post(
      'uninstall',
      forge.headers({ installationId, login: refused }),
    );

    expect(forge.issued.length).toBeGreaterThanOrEqual(3);
    expect(await served.everyRow()).toContain('jiraAppAccountLookup');
    expect(served.log.text()).toContain('/integrations/jira/app/uninstall');
    expect(await served.leaked(forge.issued)).toEqual([]);
  });
});
