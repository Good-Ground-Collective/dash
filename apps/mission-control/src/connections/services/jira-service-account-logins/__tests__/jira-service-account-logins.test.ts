import {
  SignInUnreachableError,
  SiteAccessDeniedError,
  SiteAccountNotFoundError,
} from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ConnectionsHarness,
  fixedNow,
} from '#src/connections/__tests__/support/connections-harness.ts';
import { fakeClientSecret } from '#src/connections/__tests__/support/jira-service-accounts/fake-service-account-sign-in.ts';
import { JiraServiceAccountScene } from '#src/connections/__tests__/support/jira-service-accounts/jira-service-account-scene.ts';
import { fakeJiraSite } from '#src/connections/__tests__/support/jira-site-support.ts';
import {
  JiraServiceAccountNotFoundError,
  JiraServiceAccountRefusedError,
  JiraServiceAccountSecretUnreadableError,
  JiraServiceAccountUnavailableError,
} from '#src/connections/contracts/jira-service-accounts/jira-service-account-errors.ts';

const { OWNER: owner } = JiraServiceAccountScene;
const running: ConnectionsHarness[] = [];
const minute = 60 * 1000;

class Scenes {
  static async added(): Promise<JiraServiceAccountScene> {
    const harness = new ConnectionsHarness();
    running.push(harness);
    const scene = await JiraServiceAccountScene.connected(harness);
    await scene.add();
    return scene;
  }

  static later(minutes: number): void {
    vi.setSystemTime(new Date(fixedNow.getTime() + minutes * minute));
  }

  static unreachable(): SignInUnreachableError {
    return new SignInUnreachableError({ provider: 'jira' });
  }

  static async broken(scene: JiraServiceAccountScene): Promise<boolean> {
    const account = await scene.harness.serviceAccounts.vault.find(owner);
    return account?.broken !== null;
  }

  /** An added account that a check has marked as unable to reach the site. */
  static async unreachableSite(): Promise<JiraServiceAccountScene> {
    const scene = await Scenes.added();
    scene.harness.serviceAccounts.permissions.failure =
      new SiteAccessDeniedError({ provider: 'jira', site: fakeJiraSite });
    await scene.check();
    return scene;
  }

  /** Holds the next sign-in until the returned function is called. */
  static holding(scene: JiraServiceAccountScene): () => void {
    const { signIn } = scene.harness.serviceAccounts;
    const gate = Promise.withResolvers<undefined>();
    signIn.held = gate.promise;
    return () => gate.resolve(undefined);
  }
}

beforeEach(() => {
  ConnectionsHarness.freezeClock();
});

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(running.splice(0).map(async (harness) => harness.stop()));
});

describe('RenewingJiraServiceAccountLogins', () => {
  it('gives the kept login while more than 15 minutes are left', async () => {
    const scene = await Scenes.added();
    Scenes.later(44);

    const login = await scene.logins.login(owner);

    expect(login).toEqual({
      site: fakeJiraSite,
      cloudId: 'synthetic-cloud',
      baseUrl: 'https://api.atlassian.com/ex/jira/synthetic-cloud',
      accessToken: 'synthetic-access-token-1',
      expiresAt: new Date('2026-11-26T13:00:00.000Z'),
    });
    expect(scene.harness.serviceAccounts.signIn.signedIn).toHaveLength(1);
  });

  it('renews with 15 minutes left, once for two requests at once', async () => {
    const scene = await Scenes.added();
    Scenes.later(45);

    const logins = await Promise.all([
      scene.logins.login(owner),
      scene.logins.login(owner),
    ]);
    const after = await scene.logins.login(owner);

    expect([...logins, after].map(({ accessToken }) => accessToken)).toEqual(
      Array(3).fill('synthetic-access-token-2'),
    );
    expect(scene.harness.serviceAccounts.signIn.signedIn).toHaveLength(2);
  });

  it('keeps giving the old login while Atlassian gives no answer and 10 minutes are left', async () => {
    const scene = await Scenes.added();
    scene.harness.serviceAccounts.signIn.failure = Scenes.unreachable();
    Scenes.later(50);

    const login = await scene.logins.login(owner);

    expect(login.accessToken).toBe('synthetic-access-token-1');
    expect(await Scenes.broken(scene)).toBe(false);
  });

  it('is unavailable, and not broken, with just under 10 minutes left unanswered', async () => {
    const scene = await Scenes.added();
    scene.harness.serviceAccounts.signIn.failure = Scenes.unreachable();
    Scenes.later(50 + 1 / minute);

    await expect(scene.logins.login(owner)).rejects.toBeInstanceOf(
      JiraServiceAccountUnavailableError,
    );
    expect(await Scenes.broken(scene)).toBe(false);
  });
});

describe('RenewingJiraServiceAccountLogins with a login just granted', () => {
  it.each([
    { outcome: 'gives', lifetime: 10 * minute },
    { outcome: 'withholds', lifetime: 10 * minute - 1 },
  ])(
    '$outcome a login just granted for $lifetime milliseconds',
    async ({ outcome, lifetime }) => {
      const scene = await Scenes.added();
      scene.harness.serviceAccounts.signIn.lifetimeMs = lifetime;
      Scenes.later(50);

      const answer = await scene.logins.login(owner).then(
        () => 'gives',
        (error: Error) => error.name,
      );

      expect(answer).toBe(
        outcome === 'gives' ? 'gives' : 'JiraServiceAccountUnavailableError',
      );
    },
  );
});

describe('RenewingJiraServiceAccountLogins in the connections module', () => {
  it('is what the connections module offers', async () => {
    const scene = await Scenes.added();

    const login =
      await scene.harness.module.jiraServiceAccountLogins?.login(owner);

    expect(login?.site).toBe(fakeJiraSite);
  });
});

describe('RenewingJiraServiceAccountLogins with an account that was refused', () => {
  it('marks a refused account broken, and unmarks it when a renewal works again', async () => {
    const scene = await Scenes.added();
    const { secrets } = scene.harness.serviceAccounts.signIn;
    secrets.delete(fakeClientSecret);
    Scenes.later(50);

    await expect(scene.logins.login(owner)).rejects.toBeInstanceOf(
      JiraServiceAccountRefusedError,
    );
    const whileRefused = await Scenes.broken(scene);
    secrets.add(fakeClientSecret);
    Scenes.later(55);
    const login = await scene.logins.login(owner);

    expect(whileRefused).toBe(true);
    expect(login.accessToken).toBe('synthetic-access-token-2');
    expect(await Scenes.broken(scene)).toBe(false);
  });

  it('gives a login again once the account can reach the site', async () => {
    const scene = await Scenes.unreachableSite();
    scene.harness.serviceAccounts.permissions.failure = null;
    Scenes.later(5);

    const login = await scene.logins.login(owner);

    expect(login.accessToken).toBe('synthetic-access-token-3');
    expect(await Scenes.broken(scene)).toBe(false);
  });
});

describe('RenewingJiraServiceAccountLogins pausing a broken account', () => {
  it.each([
    { after: 5 * minute - 1, signIns: 2 },
    { after: 5 * minute, signIns: 3 },
  ])(
    'has signed in $signIns times $after milliseconds after the account broke',
    async ({ after, signIns }) => {
      const scene = await Scenes.unreachableSite();
      vi.setSystemTime(new Date(fixedNow.getTime() + after));

      await expect(scene.logins.login(owner)).rejects.toMatchObject({
        reason: 'no-site-access',
      });

      expect(scene.harness.serviceAccounts.signIn.signedIn).toHaveLength(
        signIns,
      );
    },
  );
});

describe('RenewingJiraServiceAccountLogins with a broken account’s turn taken', () => {
  it('tries once for requests made at once, and answers both alike', async () => {
    const scene = await Scenes.unreachableSite();
    Scenes.later(5);

    const answers = await Promise.allSettled([
      scene.logins.login(owner),
      scene.logins.login(owner),
    ]);

    expect(answers.map(({ status }) => status)).toEqual([
      'rejected',
      'rejected',
    ]);
    expect(scene.harness.serviceAccounts.signIn.signedIn).toHaveLength(3);
  });

  it('pauses again after a try that got no answer', async () => {
    const scene = await Scenes.unreachableSite();
    const { signIn } = scene.harness.serviceAccounts;
    signIn.failure = Scenes.unreachable();
    Scenes.later(5);

    await expect(scene.logins.login(owner)).rejects.toBeInstanceOf(
      JiraServiceAccountUnavailableError,
    );
    await expect(scene.logins.login(owner)).rejects.toBeInstanceOf(
      JiraServiceAccountRefusedError,
    );

    expect(signIn.signedIn).toHaveLength(3);
  });

  it('always tries on a person’s re-check', async () => {
    const scene = await Scenes.unreachableSite();

    await scene.check();

    expect(scene.harness.serviceAccounts.signIn.signedIn).toHaveLength(3);
  });
});

describe('RenewingJiraServiceAccountLogins with a 404 for the account', () => {
  it.each([
    { site: 'still stands', cloudId: 'synthetic-cloud', broken: true },
    { site: 'is another one now', cloudId: 'another-cloud', broken: false },
  ])(
    'marks the account broken: $broken, when the site $site',
    async ({ cloudId, broken }) => {
      const scene = await Scenes.added();
      const { siteCredentialInspector, serviceAccounts } = scene.harness;
      siteCredentialInspector.failures.set(
        'synthetic-access-token-2',
        new SiteAccountNotFoundError({ provider: 'jira', site: fakeJiraSite }),
      );
      serviceAccounts.signIn.cloudId = cloudId;

      await scene.check();

      expect(await Scenes.broken(scene)).toBe(broken);
    },
  );
});

describe('RenewingJiraServiceAccountLogins when no login can be given', () => {
  it('keeps broken an account that signs in but cannot reach the site', async () => {
    const scene = await Scenes.unreachableSite();
    Scenes.later(5);

    await expect(scene.logins.login(owner)).rejects.toMatchObject({
      name: 'JiraServiceAccountRefusedError',
      reason: 'no-site-access',
    });

    expect(scene.harness.serviceAccounts.signIn.signedIn).toHaveLength(3);
    expect(await Scenes.broken(scene)).toBe(true);
  });

  it('says there is no account', async () => {
    const scene = await Scenes.added();
    await scene.call({ method: 'DELETE' });

    await expect(scene.logins.login(owner)).rejects.toBeInstanceOf(
      JiraServiceAccountNotFoundError,
    );
  });

  it('says the secret no longer opens', async () => {
    const scene = await Scenes.added();
    for (const row of scene.harness.serviceAccounts.rows.rows.values()) {
      row.sealedSecret = 'v1.AAAA.AAAA.AAAA';
    }
    Scenes.later(50);

    await expect(scene.logins.login(owner)).rejects.toBeInstanceOf(
      JiraServiceAccountSecretUnreadableError,
    );
  });
});

describe('RenewingJiraServiceAccountLogins with an account changed during a renewal', () => {
  it.each([
    { outcome: 'succeeds', refused: false },
    { outcome: 'is refused', refused: true },
  ])(
    'leaves the replacement alone when the old renewal $outcome',
    async ({ refused }) => {
      const scene = await Scenes.added();
      const { signIn } = scene.harness.serviceAccounts;
      Scenes.later(50);
      if (refused) {
        signIn.secrets.delete(fakeClientSecret);
      }
      const release = Scenes.holding(scene);
      const renewing = scene.logins.login(owner);
      await vi.waitFor(() => expect(signIn.signedIn).toHaveLength(2));
      signIn.held = null;
      signIn.secrets.add('synthetic-new-secret');
      await scene.add('synthetic-new-secret');
      const replacement = signIn.granted.at(-1);

      release();
      const login = await renewing;

      expect(login.accessToken).toBe(replacement);
      expect(await Scenes.broken(scene)).toBe(false);
    },
  );

  it('does not bring back a removed account', async () => {
    const scene = await Scenes.added();
    const { signIn } = scene.harness.serviceAccounts;
    Scenes.later(50);
    const release = Scenes.holding(scene);
    const renewing = scene.logins.login(owner);
    await vi.waitFor(() => expect(signIn.signedIn).toHaveLength(2));
    await scene.call({ method: 'DELETE' });

    release();

    await expect(renewing).rejects.toBeInstanceOf(
      JiraServiceAccountNotFoundError,
    );
    expect(scene.harness.serviceAccounts.rows.rows.size).toBe(0);
  });
});
