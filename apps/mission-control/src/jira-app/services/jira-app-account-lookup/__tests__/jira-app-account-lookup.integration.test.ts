import {
  type InspectedSiteAccount,
  SiteAccessDeniedError,
  type SiteCredentialInspector,
  SiteCredentialsRejectedError,
  type SiteLogin,
  SiteNotFoundError,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { DBOS } from '@dbos-inc/dbos-sdk';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { FakeServiceAccountSignIn } from '#src/connections/__tests__/support/jira-service-accounts/fake-service-account-sign-in.ts';
import { FakeSitePermissionReader } from '#src/connections/__tests__/support/jira-service-accounts/fake-site-permission-reader.ts';
import { JiraAppDatabase } from '#src/jira-app/__tests__/support/jira-app-database.ts';
import { JiraAppInstallRules } from '#src/jira-app/definitions/jira-app-install-rules/jira-app-install-rules.ts';
import { DrizzleJiraAppInstallRepository } from '#src/jira-app/repositories/jira-app-installs/jira-app-install-repository.ts';
import { DbosJiraAppAccountLookup } from '#src/jira-app/services/jira-app-account-lookup/jira-app-account-lookup.ts';
import { AtlassianJiraAppInstallCheck } from '#src/jira-app/services/jira-app-install-check/jira-app-install-check.ts';
import { AesGcmJiraAppLoginSeal } from '#src/jira-app/services/jira-app-login-seal/jira-app-login-seal.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';

const databaseUrl = inject('databaseUrl');
const seal = new AesGcmJiraAppLoginSeal({ tokenSecret: 'a'.repeat(32) });
const rules = new JiraAppInstallRules({ settlingMilliseconds: 1500 });

/** Answers who a login acts as from a script, by token, one answer for each ask. */
class ScriptedInspector implements SiteCredentialInspector {
  readonly asked: ({ site: string } & SiteLogin)[] = [];
  readonly script = new Map<string, Error[]>();

  async inspect(
    props: { site: string } & SiteLogin,
  ): Promise<InspectedSiteAccount> {
    this.asked.push(props);
    const token = 'accessToken' in props ? props.accessToken : props.token;
    const failure = this.script.get(token)?.shift();
    if (failure !== undefined) {
      throw failure;
    }
    return {
      site: props.site,
      accountId: 'app-account',
      accountName: 'Dash',
    };
  }
}

const inspector = new ScriptedInspector();
const where = { provider: 'jira', site: 'example.atlassian.net' };
let database: PostgresDatabase;
let installs: DrizzleJiraAppInstallRepository;
let lookup: DbosJiraAppAccountLookup;
let runtime: DbosWorkflowRuntime;

class Lookups {
  /** Keeps a just-installed app whose login reads `login`, then looks its account up to the end. */
  static async run(
    installationId: string,
    sealedFor = installationId,
  ): Promise<void> {
    const installedAt = new Date();
    const loginExpiresAt = new Date(Date.now() + 3_600_000);
    await installs.change(installationId, (stored) =>
      rules.afterCall(stored, {
        installationId,
        cloudId: 'cloud',
        site: 'example.atlassian.net',
        baseUrl: 'https://example.atlassian.net/gateway',
        environment: 'PRODUCTION',
        appVersion: '1',
        issuedAt: installedAt,
        login: {
          sealed: seal.seal({
            installationId: sealedFor,
            login: installationId,
          }),
          expiresAt: loginExpiresAt,
        },
      }),
    );
    await lookup.start({ installationId, installedAt, loginExpiresAt });
    await lookup.start({ installationId, installedAt, loginExpiresAt });
    const [started] = await Lookups.of(installationId);
    await DBOS.retrieveWorkflow(started?.workflowID ?? '').getResult();
  }

  static async of(installationId: string) {
    const all = await DBOS.listWorkflows({
      workflowName: 'jiraAppAccountLookup',
    });
    return all.filter(({ workflowID }) =>
      workflowID.startsWith(`jira-app-account-${installationId}-`),
    );
  }

  static asked(token: string) {
    return inspector.asked.filter(
      (props) => 'accessToken' in props && props.accessToken === token,
    );
  }

  static asks(installationId: string): number {
    return Lookups.asked(installationId).length;
  }
}

beforeAll(async () => {
  if (databaseUrl === null) {
    return;
  }
  const created = await JiraAppDatabase.create({
    serverUrl: databaseUrl,
    name: 'dash_test_jira_app_account_lookup',
  });
  database = created.database;
  installs = new DrizzleJiraAppInstallRepository({ database });
  const signIn = new FakeServiceAccountSignIn();
  signIn.cloudId = 'other';
  const installCheck = new AtlassianJiraAppInstallCheck({
    installs,
    inspector,
    permissions: new FakeSitePermissionReader(),
    signIn,
    seal,
    rules,
  });
  lookup = new DbosJiraAppAccountLookup({ installCheck, rules });
  lookup.registerWorkflows();
  runtime = new DbosWorkflowRuntime({
    databaseUrl: created.url,
    logLevel: 'error',
  });
  await runtime.launch();
  await lookup.activate();
}, 60_000);

afterAll(async () => {
  await runtime?.shutdown();
  await database?.close();
});

describe.skipIf(databaseUrl === null)('the Jira app account lookup', () => {
  it('asks once for one install and login, however often it is started', async () => {
    await Lookups.run('accepted');

    expect(Lookups.asked('accepted')).toEqual([
      {
        site: 'example.atlassian.net',
        baseUrl: 'https://example.atlassian.net/gateway',
        accessToken: 'accepted',
      },
    ]);
    expect(await Lookups.of('accepted')).toHaveLength(1);
    await expect(installs.find('accepted')).resolves.toMatchObject({
      accountId: 'app-account',
      missingPermissions: [],
      checkedAt: expect.any(Date),
    });
  });

  it('asks again after the settling time, and keeps the account then answered', async () => {
    inspector.script.set('early', [new SiteCredentialsRejectedError(where)]);

    await Lookups.run('early');

    expect(Lookups.asks('early')).toBe(2);
    await expect(installs.find('early')).resolves.toMatchObject({
      accountId: 'app-account',
      removedAt: null,
    });
  });

  it.each([
    ['rejected', new SiteCredentialsRejectedError(where)],
    ['denied', new SiteAccessDeniedError(where)],
  ])(
    'removes the install when the login is %s again after the settling time',
    async (installationId, refusal) => {
      inspector.script.set(installationId, [refusal, refusal]);

      await Lookups.run(installationId);

      await expect(installs.find(installationId)).resolves.toMatchObject({
        sealedLogin: null,
        removedAt: expect.any(Date),
      });
    },
  );
});

describe.skipIf(databaseUrl === null)('a lookup that learns nothing', () => {
  it.each([
    ['unfound', new SiteNotFoundError(where)],
    ['unavailable', new SiteUnavailableError(where)],
  ])(
    'leaves the install as it is when the site is %s',
    async (installationId, failure) => {
      inspector.script.set(installationId, [failure]);

      await Lookups.run(installationId);

      expect(Lookups.asks(installationId)).toBe(1);
      await expect(installs.find(installationId)).resolves.toMatchObject({
        accountId: null,
        removedAt: null,
        sealedLogin: expect.any(String),
      });
    },
  );

  it('asks nothing with a login that no longer opens', async () => {
    await Lookups.run('unopenable', 'another-install');

    expect(Lookups.asks('unopenable')).toBe(0);
    await expect(installs.find('unopenable')).resolves.toMatchObject({
      removedAt: null,
    });
  });
});
