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

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import {
  adaId,
  fixedNow,
  GithubFeedFixtures,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';
import { GithubFeedAssembly } from '#src/github-feed/services/github-feed-assembly/github-feed-assembly.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const ownedSync = {
  workspaceId: foundingWorkspaceId,
  connectionId: ownedId,
};
const databaseUrl = inject('databaseUrl');
const records = ActivityRecords.from({
  activity: GithubFeedFixtures.activity(),
  viewerLogin: 'ada',
});
const read = {
  workspaceId: foundingWorkspaceId,
  connectionId: ownedId,
  viewerLogin: 'ada',
  records,
  releaseReads: [],
  truncated: false,
};
let store: GithubRecordsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_github_record_reader',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleGithubRecordReader', () => {
  it('reads owned and guest rows back as the same feed', async () => {
    for (const connectionId of [ownedId, guestId]) {
      await GithubRecordsDatabase.required(store).writer.replace({
        workspaceId: foundingWorkspaceId,
        connectionId,
        viewerLogin: 'ada',
        records,
        releaseReads: [],
        truncated: false,
        syncedAt: fixedNow,
      });
    }

    const connections = await GithubRecordsDatabase.required(
      store,
    ).reader.recordsFor({ workspaceId: foundingWorkspaceId });
    const [owned, guest] = (['owned', 'guest'] as const).map((kind) =>
      GithubFeedAssembly.assemble(
        connections.filter((connection) => connection.kind === kind),
        { readerUserId: adaId, readerLogin: 'ada' },
      ),
    );

    expect(connections.map(({ kind }) => kind).toSorted()).toEqual([
      'guest',
      'owned',
    ]);
    expect(
      Object.fromEntries(connections.map((c) => [c.kind, c.accountKind])),
    ).toEqual({ owned: 'organization', guest: 'user' });
    expect(guest?.myPullRequests[0]?.connectionIds).toEqual([guestId]);
    expect(GithubFeedFixtures.comparable(guest)).toEqual(
      GithubFeedFixtures.comparable(owned),
    );
    expect(GithubFeedFixtures.comparable(owned).reviewRequests).toHaveLength(1);
  });
});

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubRecordReader sync targets',
  () => {
    it('lists sync targets, untried first', async () => {
      await GithubRecordsDatabase.required(store).writer.recordFailure({
        ...ownedSync,
        error: 'GitHub answered 502.',
        attemptedAt: fixedNow,
      });

      const targets = await GithubRecordsDatabase.required(
        store,
      ).reader.syncTargets({
        kinds: ['owned', 'guest'],
        limit: 10,
      });

      expect(targets.map(({ connectionId }) => connectionId)).toEqual([
        guestId,
        ownedId,
      ]);
      expect(targets[1]).toMatchObject({
        kind: 'owned',
        installationId: '42',
        account: { login: 'acme', kind: 'organization' },
        connectedBy: adaId,
      });
    });
  },
);

class StoredRepositories {
  static records(
    repositories: readonly {
      nodeId: string;
      fullName: string;
      state: 'failure' | 'success';
      archived?: boolean;
    }[],
  ) {
    return {
      ...ActivityRecords.from({
        activity: {
          ...GithubFeedFixtures.activity(),
          failedRuns: [],
          checks: [],
          reviewRequests: [],
          authoredPullRequests: [],
          mergedPullRequests: [],
          releases: [],
          assignedIssues: [],
        },
        viewerLogin: 'ada',
      }),
      repositories: repositories.map(
        ({ nodeId, fullName, state, archived }) => ({
          ...records.repositories[0]!,
          nodeId,
          fullName,
          defaultBranchState: state,
          archived: archived ?? false,
        }),
      ),
    };
  }
}

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubRecordReader failing repositories',
  () => {
    it('carries the unarchived repositories whose default branch was failing at the last read', async () => {
      await GithubRecordsDatabase.required(store).writer.replace({
        workspaceId: foundingWorkspaceId,
        connectionId: ownedId,
        viewerLogin: 'ada',
        records: StoredRepositories.records([
          { nodeId: 'R_a', fullName: 'acme/nightly', state: 'failure' },
          { nodeId: 'R_b', fullName: 'acme/green', state: 'success' },
          {
            nodeId: 'R_c',
            fullName: 'acme/retired',
            state: 'failure',
            archived: true,
          },
        ]),
        releaseReads: [],
        truncated: false,
        syncedAt: fixedNow,
      });

      const targets = await GithubRecordsDatabase.required(
        store,
      ).reader.syncTargets({ kinds: ['owned', 'guest'], limit: 10 });

      expect(
        Object.fromEntries(
          targets.map((target) => [
            target.connectionId,
            target.failingRepositories,
          ]),
        ),
      ).toEqual({ [ownedId]: ['acme/nightly'], [guestId]: [] });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubRecordReader sync targets narrowing',
  () => {
    it('narrows sync targets to one person or one connection', async () => {
      expect(
        await GithubRecordsDatabase.required(store).reader.syncTargets({
          connectionId: guestId,
          kinds: ['owned', 'guest'],
          limit: 10,
        }),
      ).toEqual([
        expect.objectContaining({ connectionId: guestId, kind: 'guest' }),
      ]);
      expect(
        await GithubRecordsDatabase.required(store).reader.syncTargets({
          connectedBy: ownedId,
          kinds: ['owned', 'guest'],
          limit: 10,
        }),
      ).toEqual([]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubRecordReader stale syncs',
  () => {
    const longAgo = new Date(fixedNow.getTime() - 60 * 60_000);
    const before = new Date(fixedNow.getTime() - 45 * 60_000);

    async function readLongAgo(connectionId: string, syncedAt: Date) {
      await GithubRecordsDatabase.required(store).writer.replace({
        ...read,
        connectionId,
        syncedAt,
      });
    }

    it('lists a stale unsuspended connection and leaves a suspended one out', async () => {
      await readLongAgo(ownedId, longAgo);
      await readLongAgo(guestId, longAgo);
      await GithubRecordsDatabase.required(store)
        .database.system.update(connectionTable)
        .set({ suspended: true })
        .where(eq(connectionTable.id, guestId));

      const stale = await GithubRecordsDatabase.required(
        store,
      ).reader.staleSyncs({ before, kinds: ['owned', 'guest'], limit: 10 });

      expect(stale).toEqual([{ connectionId: ownedId, lastSyncedAt: longAgo }]);
    });

    it('lists the stalest connections up to the limit', async () => {
      await readLongAgo(ownedId, longAgo);
      await readLongAgo(guestId, new Date(longAgo.getTime() - 60_000));

      const stale = await GithubRecordsDatabase.required(
        store,
      ).reader.staleSyncs({ before, kinds: ['owned', 'guest'], limit: 1 });

      expect(stale.map(({ connectionId }) => connectionId)).toEqual([guestId]);
    });
  },
);

const resetAt = new Date(fixedNow.getTime() + 45 * 60_000);

class Paused {
  /** When the connection's pause ends, as the next read of it finds out. */
  static async until() {
    const [target] = await GithubRecordsDatabase.required(
      store,
    ).reader.syncTargets({ connectionId: ownedId, kinds: ['owned'], limit: 1 });
    return target?.rateLimitedUntil;
  }

  static async rateLimited(attemptedAt = fixedNow) {
    await GithubRecordsDatabase.required(store).writer.recordFailure({
      ...ownedSync,
      error: 'rate limited',
      attemptedAt,
      rateLimitedUntil: resetAt,
    });
  }
}

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubRecordReader rate limit pause',
  () => {
    it('hands the reset time a failure stored to the next read of the connection, beside the last good rows', async () => {
      expect(await Paused.until()).toBeNull();
      await GithubRecordsDatabase.required(store).writer.replace({
        ...read,
        syncedAt: fixedNow,
      });
      await Paused.rateLimited(new Date(fixedNow.getTime() + 60_000));

      const [owned] = await GithubRecordsDatabase.required(
        store,
      ).reader.recordsFor({ workspaceId: foundingWorkspaceId });
      expect(owned).toMatchObject({ lastError: 'rate limited' });
      expect(owned?.records.pullRequests).toHaveLength(2);
      expect(await Paused.until()).toEqual(resetAt);
    });

    it('ends the pause when a later read is applied or a later failure is not a rate limit', async () => {
      const { writer } = GithubRecordsDatabase.required(store);
      await Paused.rateLimited();
      await writer.replace({
        ...read,
        syncedAt: resetAt,
      });
      expect(await Paused.until()).toBeNull();

      await Paused.rateLimited(new Date(resetAt.getTime() + 30_000));
      expect(await Paused.until()).toEqual(resetAt);
      await writer.recordFailure({
        ...ownedSync,
        error: 'GitHub answered 502.',
        attemptedAt: new Date(resetAt.getTime() + 60_000),
      });
      expect(await Paused.until()).toBeNull();
    });
  },
);
