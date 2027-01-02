import {
  SiteAccessDeniedError,
  SiteNotFoundError,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConnectionsHarness } from '#src/connections/__tests__/support/connections-harness.ts';
import { fakeClientSecret } from '#src/connections/__tests__/support/jira-service-accounts/fake-service-account-sign-in.ts';
import { JiraServiceAccountScene } from '#src/connections/__tests__/support/jira-service-accounts/jira-service-account-scene.ts';

const running: ConnectionsHarness[] = [];

class Scenes {
  static async started(): Promise<JiraServiceAccountScene> {
    const harness = new ConnectionsHarness();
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

describe('VaultedJiraServiceAccounts with an account changed during a check', () => {
  it.each([
    { outcome: 'succeeds', refused: false },
    { outcome: 'is refused', refused: true },
  ])(
    'leaves the replacement alone when the old check $outcome',
    async ({ refused }) => {
      const harness = new ConnectionsHarness();
      running.push(harness);
      const scene = await JiraServiceAccountScene.connected(harness);
      await scene.add();
      const { signIn, rows } = harness.serviceAccounts;
      if (refused) {
        signIn.secrets.delete(fakeClientSecret);
      }
      const gate = Promise.withResolvers<undefined>();
      signIn.held = gate.promise;
      const checking = scene.check();
      await vi.waitFor(() => expect(signIn.signedIn).toHaveLength(2));
      signIn.held = null;
      signIn.secrets.add('synthetic-new-secret');
      await scene.add('synthetic-new-secret');
      const replacement = [...rows.rows.values()].map((row) => ({ ...row }));

      gate.resolve(undefined);
      await checking;

      expect([...rows.rows.values()]).toEqual(replacement);
    },
  );
});

describe('VaultedJiraServiceAccounts checking', () => {
  it('mark a refused account as broken, and clear it once it is fixed', async () => {
    const scene = await Scenes.started();
    await scene.add();
    const { secrets } = scene.harness.serviceAccounts.signIn;

    secrets.delete(fakeClientSecret);
    const refused = await scene.check();
    secrets.add(fakeClientSecret);
    const fixed = await scene.check();

    expect(refused.statusCode).toBe(200);
    expect(refused.json()).toMatchObject({
      account: {
        broken: {
          since: '2026-11-26T12:00:00.000Z',
          reason: 'sign-in-refused',
        },
      },
    });
    expect(fixed.json()).toMatchObject({ account: { broken: null } });
  });

  it('mark an account that lost the site as broken', async () => {
    const scene = await Scenes.started();
    await scene.add();
    scene.harness.serviceAccounts.permissions.failure =
      new SiteAccessDeniedError({ provider: 'jira', site: 'x' });

    const response = await scene.check();

    expect(response.json()).toMatchObject({
      account: { broken: { reason: 'no-site-access' } },
    });
  });

  it.each([
    { answer: 'an unavailable site', error: SiteUnavailableError },
    { answer: 'a site not found', error: SiteNotFoundError },
  ])('leave the account as it was after $answer', async ({ error }) => {
    const scene = await Scenes.started();
    await scene.add();
    scene.harness.serviceAccounts.permissions.failure = new error({
      provider: 'jira',
      site: 'x',
    });
    const { rows } = scene.harness.serviceAccounts.rows;
    const before = [...rows.values()].map((row) => ({ ...row }));

    const response = await scene.check();

    expect(response.statusCode).toBe(502);
    expect([...rows.values()]).toEqual(before);
  });
});

describe('VaultedJiraServiceAccounts checking with nothing to sign in with', () => {
  it('answer that a secret no longer opens', async () => {
    const scene = await Scenes.started();
    await scene.add();
    for (const row of scene.harness.serviceAccounts.rows.rows.values()) {
      row.sealedSecret = 'v1.AAAA.AAAA.AAAA';
    }

    const response = await scene.check();

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      code: 'JIRA_SERVICE_ACCOUNT_SECRET_UNREADABLE',
    });
  });

  it('answer 404 without an account to check', async () => {
    const scene = await Scenes.started();

    const response = await scene.check();

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      code: 'JIRA_SERVICE_ACCOUNT_NOT_FOUND',
    });
  });
});
