import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import type {
  JiraAppInstall,
  JiraAppInstallCall,
} from '#src/jira-app/contracts/jira-app-install.ts';
import { JiraAppInstallRules } from '#src/jira-app/definitions/jira-app-install-rules/jira-app-install-rules.ts';
import { DrizzleJiraAppInstallRepository } from '#src/jira-app/repositories/jira-app-installs/jira-app-install-repository.ts';
import { jiraAppInstallTable } from '#src/jira-app/repositories/jira-app-installs/jira-app-installs-table.ts';
import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';

const databaseUrl = inject('databaseUrl');
const rules = new JiraAppInstallRules({});
const foundSite = 'found.atlassian.net';
let database: PostgresDatabase;
let installs: DrizzleJiraAppInstallRepository;

class Found {
  static async keep(installationId: string, kept: Partial<JiraAppInstall>) {
    await installs.change(installationId, (stored) => ({
      ...rules.afterCall(stored, Calls.of(installationId, 2)),
      site: foundSite,
      ...kept,
    }));
  }

  static async id(cloudId: string | null = 'cloud') {
    const found = await installs.findForSite({
      site: foundSite,
      cloudId,
      environment: 'PRODUCTION',
    });
    return found?.installationId;
  }
}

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

describe.skipIf(databaseUrl === null)(
  'DrizzleJiraAppInstallRepository finding a site’s install',
  () => {
    beforeAll(async () => {
      await Found.keep('old', {
        installedAt: new Date('2027-01-01T00:00:00Z'),
      });
      await Found.keep('new', {
        installedAt: new Date('2027-01-02T00:00:00Z'),
      });
      await Found.keep('removed', {
        installedAt: new Date('2027-01-03T00:00:00Z'),
        removedAt: new Date('2027-01-04T00:00:00Z'),
      });
      await Found.keep('other-cloud', {
        cloudId: 'other',
        installedAt: new Date('2027-01-05T00:00:00Z'),
      });
      await Found.keep('staging', {
        environment: 'STAGING',
        installedAt: new Date('2027-01-06T00:00:00Z'),
      });
    });

    it('takes the newest in use with that cloud id and environment', async () => {
      expect(await Found.id()).toBe('new');
    });

    it('takes any cloud id when none is asked for', async () => {
      expect(await Found.id(null)).toBe('other-cloud');
    });

    it('takes a removed one only when none is in use', async () => {
      await Found.keep('gone', {
        cloudId: 'gone',
        removedAt: new Date('2027-01-04T00:00:00Z'),
      });

      expect(await Found.id('gone')).toBe('gone');
    });

    it('answers null for a cloud id with no install', async () => {
      expect(await Found.id('absent')).toBeUndefined();
    });

    it('saves what a check learned with the account', async () => {
      const checked = {
        missingPermissions: ['create-issues' as const],
        checkedAt: new Date('2027-01-07T00:00:00Z'),
      };

      await installs.saveAccount({
        installationId: 'new',
        accountId: 'account',
        checked,
      });

      await expect(installs.find('new')).resolves.toMatchObject(checked);
    });
  },
);
