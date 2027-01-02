import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import type { JiraAppInstallCall } from '#src/jira-app/contracts/jira-app-install.ts';
import { JiraAppInstallRules } from '#src/jira-app/definitions/jira-app-install-rules/jira-app-install-rules.ts';
import { DrizzleJiraAppInstallRepository } from '#src/jira-app/repositories/jira-app-installs/jira-app-install-repository.ts';
import { jiraAppInstallTable } from '#src/jira-app/repositories/jira-app-installs/jira-app-installs-table.ts';
import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';

const databaseUrl = inject('databaseUrl');
const rules = new JiraAppInstallRules({});
let database: PostgresDatabase;
let installs: DrizzleJiraAppInstallRepository;

class Calls {
  static of(installationId: string, loginHour: number): JiraAppInstallCall {
    return {
      installationId,
      cloudId: 'cloud',
      site: 'example.atlassian.net',
      baseUrl: 'https://example.atlassian.net/gateway',
      environment: 'PRODUCTION',
      appVersion: '1',
      issuedAt: new Date('2027-01-01T00:00:00Z'),
      login: {
        sealed: `sealed-${loginHour}`,
        expiresAt: new Date(Date.UTC(2027, 0, 1, loginHour)),
      },
    };
  }

  static async receive(installationId: string, loginHour: number) {
    return installs.change(installationId, (stored) =>
      rules.afterCall(stored, Calls.of(installationId, loginHour)),
    );
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    database = await MigratedTestDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_jira_app_installs',
    });
    await database.system.delete(jiraAppInstallTable);
    installs = new DrizzleJiraAppInstallRepository({ database });
  }
}, 60_000);

afterAll(async () => {
  await database?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleJiraAppInstallRepository', () => {
  it('stores the later of two logins whichever arrives first', async () => {
    await Calls.receive('in-order', 2);
    await Calls.receive('in-order', 4);
    await Calls.receive('reversed', 4);
    await Calls.receive('reversed', 2);

    await expect(installs.find('in-order')).resolves.toMatchObject({
      sealedLogin: 'sealed-4',
    });
    await expect(installs.find('reversed')).resolves.toMatchObject({
      sealedLogin: 'sealed-4',
    });
  });

  it('stores the latest login of first calls made at once', async () => {
    const hours = [3, 9, 5, 1, 7, 2, 8, 4];

    await Promise.all(hours.map((hour) => Calls.receive('raced', hour)));

    await expect(installs.find('raced')).resolves.toMatchObject({
      sealedLogin: 'sealed-9',
    });
  });

  it('stores nothing when the change answers null', async () => {
    const answered = await installs.change('absent', () => null);

    expect(answered).toBeNull();
    await expect(installs.find('absent')).resolves.toBeNull();
  });

  it('saves the account of an install', async () => {
    await Calls.receive('named', 2);

    await installs.saveAccount({
      installationId: 'named',
      accountId: 'account',
    });

    await expect(installs.find('named')).resolves.toMatchObject({
      accountId: 'account',
      sealedLogin: 'sealed-2',
    });
  });
});
