import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import {
  fixedNow,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import type { GithubReleaseRead } from '#src/github-feed/contracts/github-records.ts';
import {
  GithubRecordWriterFixtures,
  later,
  merged,
  mergedAt,
} from '#src/github-feed/repositories/github-records/__tests__/support/github-record-writer-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

class Stored {
  static async owned() {
    return GithubRecordWriterFixtures.owned(
      GithubRecordsDatabase.required(store),
    );
  }

  /** Stores releases in two repositories, then applies a later read with the specified release coverage. */
  static afterRead(
    releaseReads: GithubReleaseRead[],
    createdAt: string | null = mergedAt,
    returned: typeof merged.releases = [],
  ) {
    return GithubRecordWriterFixtures.afterRead({
      database: GithubRecordsDatabase.required(store),
      releaseReads,
      createdAt,
      returned,
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_github_record_writer_releases',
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
  'DrizzleGithubRecordWriter drops releases deleted on GitHub',
  () => {
    it('drops the release a read of its repository, which saw them all, no longer reports', async () => {
      const stored = await Stored.afterRead([
        {
          repositoryNodeId: 'R_app',
          exhaustive: true,
          oldestCreatedAt: null,
          returnedIds: [],
        },
      ]);

      expect(stored?.releases.map(({ nodeId }) => nodeId)).toEqual([
        'REL_other',
      ]);
      expect(stored?.pullRequests.map(({ nodeId }) => nodeId)).toContain(
        'PR_3',
      );
    });

    it.each([
      ['at the release’s time', mergedAt, ['REL_other', 'REL_v1']],
      [
        'at the release’s time with a different returned release sharing it',
        mergedAt,
        ['REL_other', 'REL_returned', 'REL_v1'],
        true,
      ],
      [
        'after the release’s time',
        '2026-11-26T10:00:00Z',
        ['REL_other', 'REL_v1'],
      ],
    ])(
      'with a partial read whose oldest release was created %s',
      async (_, oldestCreatedAt, expected, tied = false) => {
        const returned = tied
          ? merged.releases.map((release) => ({
              ...release,
              nodeId: 'REL_returned',
              createdAt: mergedAt,
            }))
          : [];
        const stored = await Stored.afterRead(
          [
            {
              repositoryNodeId: 'R_app',
              exhaustive: false,
              oldestCreatedAt,
              returnedIds: returned.map(({ nodeId }) => nodeId),
            },
          ],
          mergedAt,
          returned,
        );

        expect(stored?.releases.map(({ nodeId }) => nodeId).toSorted()).toEqual(
          expected,
        );
      },
    );
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubRecordWriter reconciles a partial release read',
  () => {
    it('drops an omitted release created strictly inside the returned window', async () => {
      const stored = await Stored.afterRead([
        {
          repositoryNodeId: 'R_app',
          exhaustive: false,
          oldestCreatedAt: '2026-11-25T00:00:00Z',
          returnedIds: [],
        },
      ]);

      expect(stored?.releases.map(({ nodeId }) => nodeId)).toEqual([
        'REL_other',
      ]);
    });

    it('drops a release the partial read returned as a draft, even at its oldest creation time', async () => {
      const stored = await Stored.afterRead([
        {
          repositoryNodeId: 'R_app',
          exhaustive: false,
          oldestCreatedAt: mergedAt,
          returnedIds: ['REL_v1'],
        },
      ]);

      expect(stored?.releases.map(({ nodeId }) => nodeId)).toEqual([
        'REL_other',
      ]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubRecordWriter preserves releases outside a partial read',
  () => {
    it.each([
      [
        'a late-published release created before the returned window',
        '2026-11-20T00:00:00Z',
      ],
      ['a legacy release with no creation time', null],
    ])('keeps %s on a partial read', async (_, createdAt) => {
      const stored = await Stored.afterRead(
        [
          {
            repositoryNodeId: 'R_app',
            exhaustive: false,
            oldestCreatedAt: '2026-11-25T00:00:00Z',
            returnedIds: [],
          },
        ],
        createdAt,
      );

      expect(stored?.releases).toContainEqual(
        expect.objectContaining({
          nodeId: 'REL_v1',
          createdAt:
            createdAt === null ? null : new Date(createdAt).toISOString(),
        }),
      );
    });

    it('keeps the releases of repositories the read did not cover', async () => {
      const stored = await Stored.afterRead([]);

      expect(stored?.releases.map(({ nodeId }) => nodeId).toSorted()).toEqual([
        'REL_other',
        'REL_v1',
      ]);
    });
  },
);

class Checks {
  static async write(props: {
    checks: typeof merged.checks;
    at: Date;
  }): Promise<typeof merged.checks> {
    await GithubRecordsDatabase.required(store).writer.replace({
      workspaceId: foundingWorkspaceId,
      connectionId: ownedId,
      viewerLogin: 'ada',
      truncated: false,
      releaseReads: [],
      records: { ...merged, checks: props.checks },
      syncedAt: props.at,
    });
    return (await Stored.owned())?.records.checks ?? [];
  }

  static withLint(state: 'failure' | 'pending' | 'success') {
    return merged.checks.map((check) =>
      check.name === 'lint' ? { ...check, state } : check,
    );
  }

  static lintOf(checks: typeof merged.checks) {
    return checks.find(({ name }) => name === 'lint');
  }
}

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubRecordWriter failing_since',
  () => {
    const third = new Date(later.getTime() + 15 * 60_000);
    const fourth = new Date(third.getTime() + 15 * 60_000);

    it('keeps when a check first failed while it keeps failing, clears it on a pass, and starts fresh on a new failure', async () => {
      const first = await Checks.write({
        checks: Checks.withLint('failure'),
        at: fixedNow,
      });
      const again = await Checks.write({
        checks: Checks.withLint('failure'),
        at: later,
      });
      const passing = await Checks.write({
        checks: Checks.withLint('success'),
        at: third,
      });
      const failedAgain = await Checks.write({
        checks: Checks.withLint('failure'),
        at: fourth,
      });

      expect(Checks.lintOf(first)?.description).toBe('Lint failed');
      expect(Checks.lintOf(first)?.failingSince).toBe(fixedNow.toISOString());
      expect(Checks.lintOf(again)?.failingSince).toBe(fixedNow.toISOString());
      expect(Checks.lintOf(passing)?.failingSince).toBeNull();
      expect(Checks.lintOf(failedAgain)?.failingSince).toBe(
        fourth.toISOString(),
      );
    });

    it('never sets it on a check that is not failing', async () => {
      const stored = await Checks.write({
        checks: merged.checks,
        at: fixedNow,
      });

      expect(
        stored.find(({ name }) => name === 'codecov/patch')?.failingSince,
      ).toBeNull();
    });

    it('replaces a check that moved to a newer head and prunes one the read no longer reports', async () => {
      await Checks.write({ checks: merged.checks, at: fixedNow });

      const stored = await Checks.write({
        checks: merged.checks
          .filter(({ name }) => name !== 'codecov/patch')
          .map((check) => ({ ...check, headSha: 'newer-head' })),
        at: later,
      });

      expect(stored.map(({ name }) => name).toSorted()).toEqual([
        'build',
        'lint',
      ]);
      expect(stored.every(({ headSha }) => headSha === 'newer-head')).toBe(
        true,
      );
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubRecordWriter failing_since across a pending read',
  () => {
    const third = new Date(later.getTime() + 15 * 60_000);

    it('starts afresh when a check fails again after a pending read', async () => {
      await Checks.write({
        checks: Checks.withLint('failure'),
        at: fixedNow,
      });
      const pending = await Checks.write({
        checks: Checks.withLint('pending'),
        at: later,
      });
      const failedAgain = await Checks.write({
        checks: Checks.withLint('failure'),
        at: third,
      });

      expect(Checks.lintOf(pending)?.failingSince).toBeNull();
      expect(Checks.lintOf(failedAgain)?.failingSince).toBe(
        third.toISOString(),
      );
    });
  },
);
