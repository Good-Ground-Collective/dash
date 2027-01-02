import {
  type SiteApp,
  SiteAppLoginRefusedError,
  SiteAppSiteUnansweredError,
} from '@dash/integrations-core';
import { DBOS } from '@dbos-inc/dbos-sdk';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { JiraAppDatabase } from '#src/jira-app/__tests__/support/jira-app-database.ts';
import { JiraAppInstallRules } from '#src/jira-app/definitions/jira-app-install-rules/jira-app-install-rules.ts';
import { DrizzleJiraAppInstallRepository } from '#src/jira-app/repositories/jira-app-installs/jira-app-install-repository.ts';
import { DbosJiraAppAccountLookup } from '#src/jira-app/services/jira-app-account-lookup/jira-app-account-lookup.ts';
import { AesGcmJiraAppLoginSeal } from '#src/jira-app/services/jira-app-login-seal/jira-app-login-seal.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';

const databaseUrl = inject('databaseUrl');
const seal = new AesGcmJiraAppLoginSeal({ tokenSecret: 'a'.repeat(32) });
const rules = new JiraAppInstallRules({ settlingMilliseconds: 1500 });

/** Answers the account question from a script, by login, one answer for each ask. */
class ScriptedSiteApp implements SiteApp {
  readonly asked: string[] = [];
  readonly script = new Map<string, Error[]>();

  verifyCall(): ReturnType<SiteApp['verifyCall']> {
    return Promise.reject(new Error('No call is verified here'));
  }

  async accountOf(props: { token: string }): Promise<{ accountId: string }> {
    this.asked.push(props.token);
    const failure = this.script.get(props.token)?.shift();
    if (failure !== undefined) {
      throw failure;
    }
    return { accountId: 'app-account' };
  }
}

const siteApp = new ScriptedSiteApp();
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
      rules.called(stored, {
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

  static asks(installationId: string): number {
    return siteApp.asked.filter((login) => login === installationId).length;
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
  lookup = new DbosJiraAppAccountLookup({ installs, siteApp, seal, rules });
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

    expect(Lookups.asks('accepted')).toBe(1);
    expect(await Lookups.of('accepted')).toHaveLength(1);
    await expect(installs.find('accepted')).resolves.toMatchObject({
      accountId: 'app-account',
    });
  });

  it('asks again after the settling time, and keeps the account then answered', async () => {
    siteApp.script.set('early', [new SiteAppLoginRefusedError()]);

    await Lookups.run('early');

    expect(Lookups.asks('early')).toBe(2);
    await expect(installs.find('early')).resolves.toMatchObject({
      accountId: 'app-account',
      removedAt: null,
    });
  });

  it('removes the install when the login is refused again after the settling time', async () => {
    siteApp.script.set('refused', [
      new SiteAppLoginRefusedError(),
      new SiteAppLoginRefusedError(),
    ]);

    await Lookups.run('refused');

    await expect(installs.find('refused')).resolves.toMatchObject({
      sealedLogin: null,
      removedAt: expect.any(Date),
    });
  });

  it('leaves the install as it is when Jira gives no answer', async () => {
    siteApp.script.set('silent', [new SiteAppSiteUnansweredError()]);

    await Lookups.run('silent');

    expect(Lookups.asks('silent')).toBe(1);
    await expect(installs.find('silent')).resolves.toMatchObject({
      accountId: null,
      removedAt: null,
      sealedLogin: expect.any(String),
    });
  });

  it('asks nothing with a login that no longer opens', async () => {
    await Lookups.run('unopenable', 'another-install');

    expect(Lookups.asks('unopenable')).toBe(0);
    await expect(installs.find('unopenable')).resolves.toMatchObject({
      removedAt: null,
    });
  });
});
