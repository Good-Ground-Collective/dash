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
import { DrizzleGithubGuestRepository } from '#src/connections/repositories/github-guests/github-guest-repository.ts';
import { connectionGithubGuestCredentialTable } from '#src/connections/repositories/github-guests/github-guests-table.ts';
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

const firstId = '00000000-0000-4000-8000-0000000000e1';
const secondId = '00000000-0000-4000-8000-0000000000e2';

class Stored {
  static guests() {
    return new DrizzleGithubGuestRepository({
      database: GithubRecordsDatabase.required(store).database,
    });
  }

  static async save(
    props: Partial<Parameters<DrizzleGithubGuestRepository['save']>[0]> = {},
  ) {
    return Stored.guests().save({
      connectionId: firstId,
      connectedBy: adaId,
      workspaceId: foundingWorkspaceId,
      organization: 'acme-widgets',
      organizationId: '4242',
      organizationUrl: 'https://github.com/acme-widgets',
      viewerLogin: 'ada-example',
      sealedToken: 'v1.first',
      lastFour: 'wxyz',
      expiresAt: new Date('2026-12-31T00:00:00Z'),
      ...props,
    });
  }

  static async addedOn(dates: Record<string, string>) {
    await CredentialDates.set({
      database: GithubRecordsDatabase.required(store).database,
      table: connectionGithubGuestCredentialTable,
      dates,
    });
  }

  static async listedIds(workspaceId: string = foundingWorkspaceId) {
    const listed = await Stored.guests().list({ workspaceId });
    return listed.map((stored) => stored.connectionId);
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_github_guests',
    });
  }
});

beforeEach(async () => {
  const database = GithubRecordsDatabase.required(store).database;
  await store?.reset();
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

describe.skipIf(databaseUrl === null)('DrizzleGithubGuestRepository', () => {
  it('stores an organization as a guest connection of the github provider with its credential', async () => {
    const saved = await Stored.save();

    expect(saved).toEqual({
      connectionId: firstId,
      organization: 'acme-widgets',
      viewerLogin: 'ada-example',
      sealedToken: 'v1.first',
      lastFour: 'wxyz',
      expiresAt: '2026-12-31T00:00:00.000Z',
      reviewAccess: null,
      checkedAt: expect.any(String),
      connectedAt: expect.any(String),
    });
    const [connection] = await GithubRecordsDatabase.required(store)
      .database.system.select()
      .from(connectionTable)
      .where(eq(connectionTable.id, firstId));
    expect(connection).toMatchObject({
      provider: 'github',
      kind: 'guest',
      accountExternalId: '4242',
      accountLogin: 'acme-widgets',
      accountKind: 'organization',
      accountUrl: 'https://github.com/acme-widgets',
      installationId: null,
      connectedBy: adaId,
    });
  });

  it('stores a token that never expires', async () => {
    expect(await Stored.save({ expiresAt: null })).toMatchObject({
      expiresAt: null,
    });
  });
});

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubGuestRepository one per person in a workspace',
  () => {
    it('stores an organization once for a person in a workspace, and another organization beside it', async () => {
      await Stored.save();

      expect(await Stored.save({ connectionId: secondId })).toBeNull();
      expect(
        await Stored.save({
          connectionId: secondId,
          organization: 'acme-gadgets',
        }),
      ).not.toBeNull();
      expect(
        (await Stored.guests().list({ workspaceId: foundingWorkspaceId })).map(
          ({ organization }) => organization,
        ),
      ).toEqual(['acme-gadgets', 'acme-widgets']);
    });

    it('stores the same organization in two workspaces, each listing only its own', async () => {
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

    it('stores the same organization for each of two people in a workspace', async () => {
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
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubGuestRepository saving at once',
  () => {
    it('stores an organization for each of two people saving it at once', async () => {
      const results = await Promise.all([
        Stored.save({ connectionId: firstId }),
        Stored.save({ connectionId: secondId, connectedBy: graceId }),
      ]);

      expect(results.filter((saved) => saved !== null)).toHaveLength(2);
      expect(await Stored.listedIds()).toHaveLength(2);
    });

    it('answers a duplicate to one of two saves of an organization by one person at once, without throwing', async () => {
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
  'DrizzleGithubGuestRepository reading and removing',
  () => {
    it('finds one by its connection and leaves the app installations out of its reads', async () => {
      await Stored.save();

      expect(
        (await Stored.guests().find({ connectionId: firstId }))?.sealedToken,
      ).toBe('v1.first');
      expect(await Stored.guests().find({ connectionId: ownedId })).toBeNull();
      expect(
        await Stored.guests().list({ workspaceId: otherWorkspaceId }),
      ).toEqual([]);
    });

    it('removes a guest connection only from the workspace that holds it', async () => {
      await Stored.save();

      expect(
        await Stored.guests().remove({
          connectionId: firstId,
          workspaceId: otherWorkspaceId,
        }),
      ).toBe(false);
      expect(
        await Stored.guests().remove({
          connectionId: firstId,
          workspaceId: foundingWorkspaceId,
        }),
      ).toBe(true);
      expect(await Stored.guests().find({ connectionId: firstId })).toBeNull();
    });

    it('deletes the credential with its connection', async () => {
      await Stored.save();
      const { system } = GithubRecordsDatabase.required(store).database;

      await Stored.guests().remove({
        connectionId: firstId,
        workspaceId: foundingWorkspaceId,
      });

      expect(
        await system
          .select()
          .from(connectionGithubGuestCredentialTable)
          .where(
            eq(connectionGithubGuestCredentialTable.connectionId, firstId),
          ),
      ).toEqual([]);
    });

    it('never removes an owned GitHub connection', async () => {
      expect(
        await Stored.guests().remove({
          connectionId: ownedId,
          workspaceId: foundingWorkspaceId,
        }),
      ).toBe(false);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubGuestRepository review access',
  () => {
    it('starts unknown, records what a review attempt showed, and reads it back', async () => {
      await Stored.save();
      const { system } = GithubRecordsDatabase.required(store).database;

      const recorded = await Stored.guests().recordReviewAccess({
        connectionId: firstId,
        access: 'missing',
        at: new Date('2026-12-04T10:00:00Z'),
      });

      const [row] = await system
        .select()
        .from(connectionGithubGuestCredentialTable)
        .where(eq(connectionGithubGuestCredentialTable.connectionId, firstId));
      expect(recorded).toBe(true);
      expect(row?.reviewAccessCheckedAt?.toISOString()).toBe(
        '2026-12-04T10:00:00.000Z',
      );
      expect(
        (await Stored.guests().find({ connectionId: firstId }))?.reviewAccess,
      ).toBe('missing');
    });

    it('answers false for a connection it does not hold', async () => {
      expect(
        await Stored.guests().recordReviewAccess({
          connectionId: secondId,
          access: 'granted',
          at: new Date(),
        }),
      ).toBe(false);
    });

    it('refuses a value other than granted or missing', async () => {
      await Stored.save();
      const { system } = GithubRecordsDatabase.required(store).database;

      await expect(
        system
          .update(connectionGithubGuestCredentialTable)
          .set({ reviewAccess: 'maybe' }),
      ).rejects.toThrow();
    });

    it('starts a token stored again unknown', async () => {
      await Stored.save();
      await Stored.guests().recordReviewAccess({
        connectionId: firstId,
        access: 'granted',
        at: new Date(),
      });

      await Stored.guests().remove({
        connectionId: firstId,
        workspaceId: foundingWorkspaceId,
      });
      const again = await Stored.save({ connectionId: secondId });

      expect(again?.reviewAccess).toBeNull();
    });
  },
);
