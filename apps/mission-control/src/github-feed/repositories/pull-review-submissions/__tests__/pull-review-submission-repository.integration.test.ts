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
  adaId,
  graceId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import {
  asAda,
  asGrace,
  finishedAt,
  firstKey,
  PullReviewSubmissionRequests,
  requestedAt,
  secondKey,
  submittedOutcome,
} from '#src/github-feed/repositories/pull-review-submissions/__tests__/support/pull-review-submission-requests.ts';
import { PullReviewSubmissionRepositoryHarness } from '#src/github-feed/repositories/pull-review-submissions/__tests__/support/pull-review-submission-repository-harness.ts';
import { githubPullReviewSubmissionTable } from '#src/github-feed/repositories/pull-review-submissions/pull-review-submissions-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const adasFirstKey = { userId: adaId, idempotencyKey: firstKey };
const adasSecondKey = { userId: adaId, idempotencyKey: secondKey };
let store: GithubRecordsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_pull_reviews',
    });
  }
});

beforeEach(async () => {
  if (store === undefined) {
    return;
  }
  await store.reset();
  const system = store.database.system;
  await system.delete(userTable).where(eq(userTable.id, graceId));
  await system
    .insert(userTable)
    .values({ id: graceId, name: 'Grace', email: 'grace@example.com' });
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzlePullReviewSubmissionRepository begin',
  () => {
    it('records a pending review before anything is posted', async () => {
      const { row, replayed } =
        await PullReviewSubmissionRepositoryHarness.over(store).begin(
          PullReviewSubmissionRequests.begin({ body: null }),
        );

      expect(replayed).toBe(false);
      expect(row).toMatchObject({
        userId: adaId,
        idempotencyKey: firstKey,
        pullRequestId: 'PR_1',
        connectionId: ownedId,
        connectionKind: 'owned',
        repository: 'acme/app',
        number: 7,
        event: 'APPROVE',
        body: null,
        commitId: 'abc123',
        postedAs: 'ada',
        status: 'pending',
        githubReviewId: null,
        githubReviewUrl: null,
        errorCode: null,
        requestedAt,
        finishedAt: null,
      });
    });

    it('puts the review in the workspace of the connection it is posted through', async () => {
      await PullReviewSubmissionRepositoryHarness.withBegun(store);

      await expect(
        GithubRecordsDatabase.required(store)
          .database.system.select({
            workspaceId: githubPullReviewSubmissionTable.workspaceId,
          })
          .from(githubPullReviewSubmissionTable),
      ).resolves.toEqual([{ workspaceId: foundingWorkspaceId }]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzlePullReviewSubmissionRepository begin replays',
  () => {
    it('answers the existing row for a key already used, and changes nothing', async () => {
      const submissions = PullReviewSubmissionRepositoryHarness.over(store);
      const first = await submissions.begin(
        PullReviewSubmissionRequests.begin(),
      );
      await submissions.finish({
        ...asAda,
        id: first.row.id,
        finishedAt,
        outcome: submittedOutcome,
      });

      const again = await submissions.begin(
        PullReviewSubmissionRequests.begin({
          event: 'COMMENT',
          body: 'Different text.',
        }),
      );

      expect(again.replayed).toBe(true);
      expect(again.row.id).toBe(first.row.id);
      expect(again.row).toMatchObject({
        event: 'APPROVE',
        body: 'Looks good.',
        status: 'submitted',
        githubReviewId: '99',
      });
    });

    it('lets exactly one of two simultaneous requests with a key begin', async () => {
      const submissions = PullReviewSubmissionRepositoryHarness.over(store);

      const results = await Promise.all([
        submissions.begin(PullReviewSubmissionRequests.begin()),
        submissions.begin(PullReviewSubmissionRequests.begin()),
      ]);

      expect(results.filter(({ replayed }) => !replayed)).toHaveLength(1);
      expect(results.filter(({ replayed }) => replayed)).toHaveLength(1);
      expect(results[0].row.id).toBe(results[1].row.id);
      expect(await submissions.findByKey(adasFirstKey)).toEqual(results[0].row);
    });

    it('lets two people use the same key and one person use two keys', async () => {
      const submissions = PullReviewSubmissionRepositoryHarness.over(store);
      const requests = PullReviewSubmissionRequests;

      const results = [
        await submissions.begin(requests.begin()),
        await submissions.begin(requests.begin({ userId: graceId })),
        await submissions.begin(requests.begin({ idempotencyKey: secondKey })),
      ];

      expect(results.map(({ replayed }) => replayed)).toEqual([
        false,
        false,
        false,
      ]);
      expect(new Set(results.map(({ row }) => row.id)).size).toBe(3);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzlePullReviewSubmissionRepository finish',
  () => {
    it('marks a review submitted with GitHub’s review id and URL', async () => {
      const { submissions, row } =
        await PullReviewSubmissionRepositoryHarness.withBegun(store);

      const changed = await submissions.finish({
        ...asAda,
        id: row.id,
        finishedAt,
        outcome: submittedOutcome,
      });

      expect(changed).toBe(true);
      expect(
        await submissions.find({
          ...asAda,
          id: row.id,
        }),
      ).toEqual({
        ...row,
        status: 'submitted',
        githubReviewId: '99',
        githubReviewUrl: 'https://github.com/acme/app/pull/7#review-99',
        finishedAt,
      });
    });

    it('marks a review failed with the error code', async () => {
      const { submissions, row } =
        await PullReviewSubmissionRepositoryHarness.withBegun(store);

      const changed = await submissions.finish({
        ...asAda,
        id: row.id,
        finishedAt,
        outcome: { status: 'failed', errorCode: 'github_forbidden' },
      });

      expect(changed).toBe(true);
      expect(
        await submissions.find({
          ...asAda,
          id: row.id,
        }),
      ).toEqual({
        ...row,
        status: 'failed',
        errorCode: 'github_forbidden',
        finishedAt,
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzlePullReviewSubmissionRepository finish refusals',
  () => {
    it('refuses a review that already finished', async () => {
      const { submissions, row } =
        await PullReviewSubmissionRepositoryHarness.withBegun(store);
      await submissions.finish({
        ...asAda,
        id: row.id,
        finishedAt,
        outcome: { status: 'failed', errorCode: 'github_forbidden' },
      });

      const again = await submissions.finish({
        ...asAda,
        id: row.id,
        finishedAt: new Date('2026-12-03T13:00:00.000Z'),
        outcome: submittedOutcome,
      });

      expect(again).toBe(false);
      expect(
        await submissions.find({
          ...asAda,
          id: row.id,
        }),
      ).toMatchObject({ status: 'failed', githubReviewId: null, finishedAt });
    });

    it('refuses another person’s review and leaves it pending', async () => {
      const { submissions, row } =
        await PullReviewSubmissionRepositoryHarness.withBegun(store);

      const changed = await submissions.finish({
        ...asGrace,
        id: row.id,
        finishedAt,
        outcome: { status: 'failed', errorCode: 'github_forbidden' },
      });

      expect(changed).toBe(false);
      expect(
        await submissions.find({
          ...asAda,
          id: row.id,
        }),
      ).toEqual(row);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzlePullReviewSubmissionRepository reads',
  () => {
    it('finds a review by id and by key, and answers null when there is none', async () => {
      const { submissions, row } =
        await PullReviewSubmissionRepositoryHarness.withBegun(store);

      expect(
        await submissions.find({
          ...asAda,
          id: row.id,
        }),
      ).toEqual(row);
      expect(await submissions.findByKey(adasFirstKey)).toEqual(row);
      expect(await submissions.findByKey(adasSecondKey)).toBeNull();
    });

    it('never answers another person’s review', async () => {
      const { submissions, row } =
        await PullReviewSubmissionRepositoryHarness.withBegun(store);

      expect(
        await submissions.find({
          ...asGrace,
          id: row.id,
        }),
      ).toBeNull();
      expect(
        await submissions.findByKey({
          userId: graceId,
          idempotencyKey: firstKey,
        }),
      ).toBeNull();
    });

    it('answers null for an id or key that is not a uuid', async () => {
      const submissions = PullReviewSubmissionRepositoryHarness.over(store);

      expect(
        await submissions.find({
          ...asAda,
          id: 'not-a-uuid',
        }),
      ).toBeNull();
      expect(
        await submissions.findByKey({
          userId: adaId,
          idempotencyKey: 'not-a-uuid',
        }),
      ).toBeNull();
    });
  },
);
