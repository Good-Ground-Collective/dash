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
import { CredentialDates } from '#src/connections/__tests__/support/workspaces/credential-dates.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { DrizzleJiraSiteRepository } from '#src/connections/repositories/jira-sites/jira-site-repository.ts';
import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import {
  adaId,
  graceId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const databaseUrl = inject('databaseUrl');
const otherWorkspaceId = '00000000-0000-4000-8000-0000000000b0';
let store: GithubRecordsDatabase | undefined;

const firstId = '00000000-0000-4000-8000-0000000000f1';
const secondId = '00000000-0000-4000-8000-0000000000f2';

class Stored {
  static sites() {
    return new DrizzleJiraSiteRepository({
      database: GithubRecordsDatabase.required(store).database,
    });
  }

  static async save(
    props: Partial<Parameters<DrizzleJiraSiteRepository['save']>[0]> = {},
  ) {
    return Stored.sites().save({
      connectionId: firstId,
      connectedBy: adaId,
      workspaceId: foundingWorkspaceId,
      site: 'example-synthetic.atlassian.net',
      email: 'dev@example.com',
      accountId: 'synthetic-account-1',
      accountName: 'Dev Example',
      sealedToken: 'v1.first',
      lastFour: 'abcd',
      ...props,
    });
  }

  static async addedOn(dates: Record<string, string>) {
    await CredentialDates.set({
      database: GithubRecordsDatabase.required(store).database,
      table: connectionJiraCredentialTable,
      dates,
    });
  }

  static async listedIds(workspaceId: string = foundingWorkspaceId) {
    const listed = await Stored.sites().list({ workspaceId });
    return listed.map((stored) => stored.connectionId);
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_jira_sites',
    });
  }
});

beforeEach(async () => {
  const database = GithubRecordsDatabase.required(store).database;
  await store?.reset();
  await database.system
    .delete(connectionTable)
    .where(eq(connectionTable.provider, 'jira'));
  await database.system.delete(userTable).where(eq(userTable.id, graceId));
  await database.system
    .insert(userTable)
    .values({ id: graceId, name: 'Grace', email: 'grace@example.com' });
  await database.system
    .insert(workspaceTable)
    .values({ id: otherWorkspaceId, name: 'Another workspace' })
    .onConflictDoNothing();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleJiraSiteRepository', () => {
  it('stores a site as a guest connection of the jira provider with its credential', async () => {
    const saved = await Stored.save();

    expect(saved).toEqual({
      connectionId: firstId,
      connectedBy: adaId,
      site: 'example-synthetic.atlassian.net',
      email: 'dev@example.com',
      accountName: 'Dev Example',
      sealedToken: 'v1.first',
      lastFour: 'abcd',
      checkedAt: expect.any(String),
      connectedAt: expect.any(String),
    });
    const [connection] = await GithubRecordsDatabase.required(store)
      .database.system.select()
      .from(connectionTable)
      .where(eq(connectionTable.id, firstId));
    expect(connection).toMatchObject({
      provider: 'jira',
      kind: 'guest',
      accountExternalId: 'synthetic-account-1',
      accountUrl: 'https://example-synthetic.atlassian.net',
      installationId: null,
      connectedBy: adaId,
    });
  });

  it('stores a site once for each email for a person in a workspace, and another site or email beside it', async () => {
    await Stored.save();

    expect(await Stored.save({ connectionId: secondId })).toBeNull();
    expect(
      await Stored.save({
        connectionId: secondId,
        email: 'other@example.com',
      }),
    ).not.toBeNull();
    expect(
      (await Stored.sites().list({ workspaceId: foundingWorkspaceId })).map(
        ({ email }) => email,
      ),
    ).toEqual(['dev@example.com', 'other@example.com']);
  });
});

describe.skipIf(databaseUrl === null)(
  'DrizzleJiraSiteRepository one per person in a workspace',
  () => {
    it('stores the same site and email in two workspaces, each listing only its own', async () => {
      await Stored.save();

      const theirs = await Stored.save({
        connectionId: secondId,
        connectedBy: graceId,
        workspaceId: otherWorkspaceId,
      });

      expect(theirs).not.toBeNull();
      expect(await Stored.listedIds()).toEqual([firstId]);
      expect(await Stored.listedIds(otherWorkspaceId)).toEqual([secondId]);
    });

    it('stores the same site and email for each of two people in a workspace', async () => {
      await Stored.save({ connectionId: secondId, connectedBy: graceId });
      await Stored.save();

      await Stored.addedOn({
        [secondId]: '2026-11-01',
        [firstId]: '2026-11-02',
      });
      expect(await Stored.listedIds()).toEqual([secondId, firstId]);

      await Stored.addedOn({ [firstId]: '2026-11-01' });
      expect(await Stored.listedIds()).toEqual([firstId, secondId]);
    });

    it('stores a site for each of two people saving it at once', async () => {
      const results = await Promise.all([
        Stored.save({ connectionId: firstId }),
        Stored.save({ connectionId: secondId, connectedBy: graceId }),
      ]);

      expect(results.filter((saved) => saved !== null)).toHaveLength(2);
      expect(await Stored.listedIds()).toHaveLength(2);
    });

    it('answers a duplicate to one of two saves of a site by one person at once, without throwing', async () => {
      const results = await Promise.all([
        Stored.save({ connectionId: firstId }),
        Stored.save({ connectionId: secondId }),
      ]);

      expect(results.filter((saved) => saved !== null)).toHaveLength(1);
      expect(await Stored.listedIds()).toHaveLength(1);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleJiraSiteRepository reading and removing',
  () => {
    it('lists only the sites of a workspace, and finds one by its connection', async () => {
      await Stored.save();

      expect(
        await Stored.sites().list({ workspaceId: otherWorkspaceId }),
      ).toEqual([]);
      expect(await Stored.listedIds()).toHaveLength(1);
      expect(
        (await Stored.sites().find({ connectionId: firstId }))?.sealedToken,
      ).toBe('v1.first');
      expect(await Stored.sites().find({ connectionId: secondId })).toBeNull();
    });

    it('keeps the GitHub connections out of its reads', async () => {
      expect(
        await Stored.sites().list({ workspaceId: foundingWorkspaceId }),
      ).toEqual([]);
    });

    it('removes a site only from the workspace that holds it', async () => {
      await Stored.save();

      expect(
        await Stored.sites().remove({
          connectionId: firstId,
          workspaceId: otherWorkspaceId,
        }),
      ).toBe(false);
      expect(
        await Stored.sites().find({ connectionId: firstId }),
      ).not.toBeNull();
      expect(
        await Stored.sites().remove({
          connectionId: firstId,
          workspaceId: foundingWorkspaceId,
        }),
      ).toBe(true);
      expect(await Stored.sites().find({ connectionId: firstId })).toBeNull();
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleJiraSiteRepository deleting',
  () => {
    it('deletes the credential with its connection', async () => {
      await Stored.save();
      const { system } = GithubRecordsDatabase.required(store).database;

      await Stored.sites().remove({
        connectionId: firstId,
        workspaceId: foundingWorkspaceId,
      });

      expect(
        await system
          .select()
          .from(connectionJiraCredentialTable)
          .where(eq(connectionJiraCredentialTable.connectionId, firstId)),
      ).toEqual([]);
    });

    it('never removes a GitHub connection', async () => {
      expect(
        await Stored.sites().remove({
          connectionId: ownedId,
          workspaceId: foundingWorkspaceId,
        }),
      ).toBe(false);
    });
  },
);
