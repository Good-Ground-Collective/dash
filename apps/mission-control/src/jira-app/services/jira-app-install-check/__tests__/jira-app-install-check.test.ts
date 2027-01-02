import {
  SiteAccessDeniedError,
  SiteAccountNotFoundError,
  SiteNotFoundError,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { FakeServiceAccountSignIn } from '#src/connections/__tests__/support/jira-service-accounts/fake-service-account-sign-in.ts';
import { FakeSitePermissionReader } from '#src/connections/__tests__/support/jira-service-accounts/fake-site-permission-reader.ts';
import {
  FakeSiteCredentialInspector,
  fakeJiraAccount,
} from '#src/connections/__tests__/support/jira-site-support.ts';
import { InMemoryJiraAppInstallRepository } from '#src/jira-app/__tests__/support/in-memory-jira-app-install-repository.ts';
import { JiraAppInstallRules } from '#src/jira-app/definitions/jira-app-install-rules/jira-app-install-rules.ts';
import { AtlassianJiraAppInstallCheck } from '#src/jira-app/services/jira-app-install-check/jira-app-install-check.ts';
import { AesGcmJiraAppLoginSeal } from '#src/jira-app/services/jira-app-login-seal/jira-app-login-seal.ts';

const where = { provider: 'jira', site: 'example.atlassian.net' };
const notFound = new SiteAccountNotFoundError(where);

const givenPropsSchema = z.object({ stands: z.boolean().default(true) });

class Given {
  readonly installs = new InMemoryJiraAppInstallRepository();
  readonly inspector = new FakeSiteCredentialInspector();
  readonly permissions = new FakeSitePermissionReader();
  readonly check: AtlassianJiraAppInstallCheck;

  constructor(props: z.input<typeof givenPropsSchema> = {}) {
    const { stands } = givenPropsSchema.parse(props);
    const seal = new AesGcmJiraAppLoginSeal({ tokenSecret: 'a'.repeat(32) });
    const rules = new JiraAppInstallRules({ settlingMilliseconds: 0 });
    const signIn = new FakeServiceAccountSignIn();
    signIn.cloudId = stands ? 'cloud' : 'other';
    this.check = new AtlassianJiraAppInstallCheck({
      installs: this.installs,
      inspector: this.inspector,
      permissions: this.permissions,
      signIn,
      seal,
      rules,
    });
    this.inspector.accounts.set('login', fakeJiraAccount);
    const installedAt = new Date(Date.now() - 60_000);
    this.installs.rows.set(
      'install',
      rules.afterCall(null, {
        installationId: 'install',
        cloudId: 'cloud',
        site: where.site,
        baseUrl: 'https://example.atlassian.net/gateway',
        environment: 'PRODUCTION',
        appVersion: '1',
        issuedAt: installedAt,
        login: {
          sealed: seal.seal({ installationId: 'install', login: 'login' }),
          expiresAt: new Date(Date.now() + 3_600_000),
        },
      }),
    );
  }

  async run() {
    const outcome = await this.check.check('install');
    return { outcome, install: await this.installs.find('install') };
  }
}

describe('AtlassianJiraAppInstallCheck', () => {
  it('keeps the account and what it may not do', async () => {
    const given = new Given();
    given.permissions.lacking = ['add-comments'];

    const { outcome, install } = await given.run();

    expect(outcome).toBe('saved');
    expect(install).toMatchObject({
      accountId: fakeJiraAccount.accountId,
      missingPermissions: ['add-comments'],
      checkedAt: expect.any(Date),
    });
  });

  it('keeps the account when the permissions get no usable answer', async () => {
    const given = new Given();
    given.permissions.failure = new SiteUnavailableError(where);

    const { outcome, install } = await given.run();

    expect(outcome).toBe('saved');
    expect(install).toMatchObject({
      accountId: fakeJiraAccount.accountId,
      missingPermissions: null,
      checkedAt: null,
    });
  });

  it('takes a refusal of the permissions question as a refused login', async () => {
    const given = new Given();
    given.permissions.failure = new SiteAccessDeniedError(where);

    const { outcome, install } = await given.run();

    expect(outcome).toBe('refused');
    expect(install?.removedAt).toEqual(expect.any(Date));
  });

  it('takes a 404 on a site that still stands as a refused login', async () => {
    const given = new Given();
    given.inspector.failures.set('login', notFound);

    const { outcome, install } = await given.run();

    expect(outcome).toBe('refused');
    expect(install).toMatchObject({ sealedLogin: null });
  });

  it.each([
    ['a 404 on a site that no longer stands', notFound, false],
    ['a site not found without a 404', new SiteNotFoundError(where), true],
  ])('leaves the install after %s', async (_title, failure, stands) => {
    const given = new Given({ stands });
    given.inspector.failures.set('login', failure);

    const { outcome, install } = await given.run();

    expect(outcome).toBe('unanswered');
    expect(install).toMatchObject({ removedAt: null });
  });
});
