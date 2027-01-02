import { eq } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import {
  DrizzleJiraServiceAccountRepository,
  type NewJiraServiceAccount,
} from '#src/connections/repositories/jira-service-accounts/jira-service-account-repository.ts';
import { jiraServiceAccountTable } from '#src/connections/repositories/jira-service-accounts/jira-service-accounts-table.ts';
import { adaId } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const site = 'example-synthetic.atlassian.net';
const owner = { workspaceId: foundingWorkspaceId, site };
const expiry = new Date('2026-11-26T13:00:00Z');
const brokenAt = new Date('2026-11-26T12:00:00Z');
let store: GithubRecordsDatabase | undefined;

class Stored {
  static accounts() {
    return new DrizzleJiraServiceAccountRepository({
      database: GithubRecordsDatabase.required(store).database,
    });
  }

  static async replace(
    props: Partial<NewJiraServiceAccount> = {},
  ): Promise<string> {
    const id = crypto.randomUUID();
    await Stored.accounts().replace({
      ...owner,
      id,
      cloudId: 'cloud',
      baseUrl: 'https://api.atlassian.com/ex/jira/cloud',
      clientId: 'client',
      sealedSecret: 'v1.secret',
      sealedAccessToken: 'v1.login',
      accessTokenExpiresAt: expiry,
      accountId: 'bot',
      accountName: 'Bot',
      missingPermissions: ['create-issues'],
      checkedAt: brokenAt,
      addedBy: adaId,
      ...props,
    });
    return id;
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_jira_service_accounts',
    });
  }
});

beforeEach(async () => {
  if (store === undefined) {
    return;
  }
  await store.database.system.delete(jiraServiceAccountTable);
  await store.reset();
});

afterAll(async () => {
  await store?.database.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleJiraServiceAccountRepository',
  () => {
    it('finds the account a workspace keeps for a site', async () => {
      const id = await Stored.replace();

      expect(await Stored.accounts().find(owner)).toMatchObject({
        id,
        missingPermissions: ['create-issues'],
        accessTokenExpiresAt: expiry,
        broken: null,
        addedBy: adaId,
      });
    });

    it('keeps the time an account first broke, until a checked login is kept', async () => {
      const id = await Stored.replace();
      const key = { workspaceId: foundingWorkspaceId, id };
      const accounts = Stored.accounts();

      await accounts.markBroken({
        ...key,
        reason: 'sign-in-refused',
        at: brokenAt,
      });
      await accounts.markBroken({
        ...key,
        reason: 'no-site-access',
        at: expiry,
      });
      const broken = (await accounts.find(owner))?.broken;
      const login = { ...key, accessTokenExpiresAt: expiry };
      await accounts.keepLogin({ ...login, sealedAccessToken: 'v1.unchecked' });
      const unchecked = (await accounts.find(owner))?.broken;
      await accounts.keepLogin({
        ...login,
        sealedAccessToken: 'v1.new',
        checked: {
          accountId: 'bot',
          accountName: 'Bot',
          missingPermissions: [],
          checkedAt: expiry,
        },
      });

      expect(broken).toEqual({ since: brokenAt, reason: 'no-site-access' });
      expect(unchecked).toEqual(broken);
      expect(await accounts.find(owner)).toMatchObject({
        sealedAccessToken: 'v1.new',
        accountName: 'Bot',
        broken: null,
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleJiraServiceAccountRepository with an account replaced or gone',
  () => {
    it('changes nothing for an account that was replaced', async () => {
      const old = { workspaceId: foundingWorkspaceId, id: '' };
      old.id = await Stored.replace();
      await Stored.replace({ accountName: 'Second' });
      const accounts = Stored.accounts();

      const kept = await accounts.keepLogin({
        ...old,
        sealedAccessToken: 'v1.late',
        accessTokenExpiresAt: expiry,
      });
      const marked = await accounts.markBroken({
        ...old,
        reason: 'sign-in-refused',
        at: brokenAt,
      });

      expect([kept, marked]).toEqual([false, false]);
      expect(await accounts.find(owner)).toMatchObject({
        accountName: 'Second',
        sealedAccessToken: 'v1.login',
        broken: null,
      });
    });

    it('removes the account of a site once', async () => {
      await Stored.replace();

      expect(await Stored.accounts().remove(owner)).toBe(true);
      expect(await Stored.accounts().remove(owner)).toBe(false);
      expect(await Stored.accounts().find(owner)).toBeNull();
    });

    it('keeps the account when the person who added it is deleted', async () => {
      await Stored.replace();
      const { system } = GithubRecordsDatabase.required(store).database;

      await system.delete(userTable).where(eq(userTable.id, adaId));

      expect(await Stored.accounts().find(owner)).toMatchObject({
        addedBy: null,
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleJiraServiceAccountRepository trying and listing accounts',
  () => {
    it('gives one turn to try a broken account within a pause', async () => {
      const key = {
        workspaceId: foundingWorkspaceId,
        id: await Stored.replace(),
      };
      const accounts = Stored.accounts();
      const turn = { ...key, at: expiry, before: brokenAt };

      const working = await accounts.claimRetry(turn);
      await accounts.markBroken({
        ...key,
        reason: 'no-site-access',
        at: brokenAt,
      });
      const taken = await Promise.all([
        accounts.claimRetry(turn),
        accounts.claimRetry(turn),
      ]);

      expect(working).toBe(false);
      expect(taken.toSorted()).toEqual([false, true]);
    });

    it('lists a workspace’s accounts and no other’s', async () => {
      const id = await Stored.replace();
      const accounts = Stored.accounts();

      await expect(accounts.list(owner)).resolves.toMatchObject([{ id }]);
      await expect(
        accounts.list({ workspaceId: crypto.randomUUID() }),
      ).resolves.toEqual([]);
    });
  },
);
