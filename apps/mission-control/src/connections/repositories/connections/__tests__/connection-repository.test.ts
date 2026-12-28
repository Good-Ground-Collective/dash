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

import { ConnectionWorkspaceCases } from '#src/connections/__tests__/support/workspaces/connection-workspace-cases.ts';
import { acmeInstallation } from '#src/connections/__tests__/support/fake-connect-flow.ts';
import { InMemoryConnectionRepository } from '#src/connections/__tests__/support/in-memory-connections.ts';
import { DrizzleConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { adaId } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const otherWorkspaceId = '00000000-0000-4000-8000-0000000000b0';
const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

class Stored {
  static repository() {
    return new DrizzleConnectionRepository({
      database: GithubRecordsDatabase.required(store).database,
    });
  }

  /** Records a suspended installation 7, then suspends acme (42), so 7 is the least recently updated. */
  static async suspendBoth() {
    const repository = Stored.repository();
    await repository.saveOwned({
      provider: 'github',
      workspaceId: foundingWorkspaceId,
      connectedBy: adaId,
      installation: { ...acmeInstallation, externalId: '7', suspended: true },
    });
    await repository.setSuspended({
      provider: 'github',
      installationId: '42',
      suspended: true,
    });
    return repository;
  }

  static async makerOf(connectionId: string) {
    const [row] = await GithubRecordsDatabase.required(store)
      .database.system.select({ connectedBy: connectionTable.connectedBy })
      .from(connectionTable)
      .where(eq(connectionTable.id, connectionId));
    return row?.connectedBy ?? undefined;
  }

  static async acme() {
    const owned = await Stored.repository().listOwned({
      provider: 'github',
      workspaceId: foundingWorkspaceId,
    });
    return owned.find(({ installationId }) => installationId === '42');
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_connection_lifecycle',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleConnectionRepository installation changes',
  () => {
    it('replaces the repositories of a recorded connection from a fresh read', async () => {
      await expect(
        Stored.repository().refreshOwned({
          provider: 'github',
          installation: acmeInstallation,
        }),
      ).resolves.toBe(true);

      expect((await Stored.acme())?.repositories).toEqual(
        acmeInstallation.repositories,
      );
    });

    it('refreshes nothing for an installation Dash has no connection for', async () => {
      await expect(
        Stored.repository().refreshOwned({
          provider: 'github',
          installation: { ...acmeInstallation, externalId: '7' },
        }),
      ).resolves.toBe(false);
      expect(
        await Stored.repository().hasInstallation({
          provider: 'github',
          installationId: '7',
        }),
      ).toBe(false);
    });

    it('records a suspension and its end', async () => {
      const target = { provider: 'github', installationId: '42' };

      await Stored.repository().setSuspended({ ...target, suspended: true });
      expect(await Stored.acme()).toMatchObject({ suspended: true });

      await Stored.repository().setSuspended({ ...target, suspended: false });
      expect(await Stored.acme()).toMatchObject({ suspended: false });
    });

    it('removes the connection of an uninstalled app', async () => {
      await Stored.repository().removeInstallation({
        provider: 'github',
        installationId: '42',
      });

      expect(await Stored.acme()).toBeUndefined();
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleConnectionRepository suspended connections',
  () => {
    it('lists suspended owned connections of the providers asked about, least recently updated first', async () => {
      const repository = await Stored.suspendBoth();

      await expect(
        repository.listSuspended({ providers: ['github'], limit: 50 }),
      ).resolves.toEqual([
        { provider: 'github', installationId: '7' },
        { provider: 'github', installationId: '42' },
      ]);
      await expect(
        repository.listSuspended({ providers: ['github'], limit: 1 }),
      ).resolves.toHaveLength(1);
      await expect(
        repository.listSuspended({ providers: ['jira'], limit: 50 }),
      ).resolves.toEqual([]);
    });

    it('moves a touched suspension to the back without touching an active connection', async () => {
      const repository = await Stored.suspendBoth();

      await repository.touchSuspended({
        provider: 'github',
        installationId: '7',
      });
      await expect(
        repository.listSuspended({ providers: ['github'], limit: 50 }),
      ).resolves.toEqual([
        { provider: 'github', installationId: '42' },
        { provider: 'github', installationId: '7' },
      ]);

      await repository.setSuspended({
        provider: 'github',
        installationId: '42',
        suspended: false,
      });
      const before = (await Stored.acme())?.updatedAt;
      await repository.touchSuspended({
        provider: 'github',
        installationId: '42',
      });
      expect((await Stored.acme())?.updatedAt).toBe(before);
    });
  },
);

describe('InMemoryConnectionRepository', () => {
  let repository = new InMemoryConnectionRepository();
  beforeEach(() => {
    repository = new InMemoryConnectionRepository();
  });
  ConnectionWorkspaceCases.define(() => ({
    repository,
    held: foundingWorkspaceId,
    other: otherWorkspaceId,
    maker: adaId,
    makerOf: async (connectionId) => repository.makers.get(connectionId),
  }));
});

describe.skipIf(databaseUrl === null)(
  'DrizzleConnectionRepository connection order',
  () => {
    it('lists connections of one account recorded at the same time by id', async () => {
      const { system } = GithubRecordsDatabase.required(store).database;
      const ids = [
        '00000000-0000-4000-8000-000000000027',
        '00000000-0000-4000-8000-000000000020',
      ];
      await system
        .insert(workspaceTable)
        .values({ id: otherWorkspaceId, name: 'Other' })
        .onConflictDoNothing();
      await system.insert(connectionTable).values(
        ids.map((id) => ({
          id,
          workspaceId: otherWorkspaceId,
          provider: 'github',
          kind: 'owned' as const,
          installationId: id,
          accountExternalId: id,
          accountLogin: 'tied-org',
          accountKind: 'organization' as const,
          accountUrl: 'https://github.com/tied-org',
          settingsUrl: 'https://github.com/tied-org/settings',
          repositorySelection: 'all' as const,
          createdAt: new Date('2026-01-01T00:00:00Z'),
        })),
      );

      const listed = await Stored.repository().listOwned({
        provider: 'github',
        workspaceId: otherWorkspaceId,
      });

      expect(listed.map(({ id }) => id)).toEqual(ids.toReversed());
    });
  },
);

describe.skipIf(databaseUrl === null)('DrizzleConnectionRepository', () => {
  beforeEach(async () => {
    await GithubRecordsDatabase.required(store)
      .database.system.insert(workspaceTable)
      .values({ id: otherWorkspaceId, name: 'Other' })
      .onConflictDoNothing();
  });
  ConnectionWorkspaceCases.define(() => ({
    repository: Stored.repository(),
    held: foundingWorkspaceId,
    other: otherWorkspaceId,
    maker: adaId,
    makerOf: Stored.makerOf,
  }));
});
