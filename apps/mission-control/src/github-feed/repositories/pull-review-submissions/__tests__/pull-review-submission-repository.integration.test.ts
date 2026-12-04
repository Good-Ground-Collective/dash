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
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import {
  adaId,
  graceId,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import {
  firstKey,
  PullReviewSubmissionRequests,
  requestedAt,
  submittedOutcome,
} from '#src/github-feed/repositories/pull-review-submissions/__tests__/support/pull-review-submission-requests.ts';
import { DrizzlePullReviewSubmissionRepository } from '#src/github-feed/repositories/pull-review-submissions/pull-review-submission-repository.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

const finishedAt = new Date('2026-12-03T12:00:05.000Z');
const secondKey = '30000000-0000-4000-8000-000000000002';

class Submissions {
  static current(): DrizzlePullReviewSubmissionRepository {
    return new DrizzlePullReviewSubmissionRepository({
      database: GithubRecordsDatabase.required(store).database,
    });
  }
}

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
  const orm = store.database.orm;
  await orm.delete(userTable).where(eq(userTable.id, graceId));
  await orm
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
      const { row, replayed } = await Submissions.current().begin(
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
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzlePullReviewSubmissionRepository begin replays',
  () => {
    it('answers the existing row for a key already used, and changes nothing', async () => {
      const submissions = Submissions.current();
      const first = await submissions.begin(
        PullReviewSubmissionRequests.begin(),
      );
      await submissions.finish({
        userId: adaId,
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

    it('lets two people use the same key and one person use two keys', async () => {
      const submissions = Submissions.current();
      const requests = PullReviewSubmissionRequests;

      const results = [];
      results.push(await submissions.begin(requests.begin()));
      results.push(
        await submissions.begin(requests.begin({ userId: graceId })),
      );
      results.push(
        await submissions.begin(requests.begin({ idempotencyKey: secondKey })),
      );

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
      const submissions = Submissions.current();
      const { row } = await submissions.begin(
        PullReviewSubmissionRequests.begin(),
      );

      const changed = await submissions.finish({
        userId: adaId,
        id: row.id,
        finishedAt,
        outcome: submittedOutcome,
      });

      expect(changed).toBe(true);
      expect(await submissions.find({ userId: adaId, id: row.id })).toEqual({
        ...row,
        status: 'submitted',
        githubReviewId: '99',
        githubReviewUrl: 'https://github.com/acme/app/pull/7#review-99',
        finishedAt,
      });
    });

    it('marks a review failed with the error code', async () => {
      const submissions = Submissions.current();
      const { row } = await submissions.begin(
        PullReviewSubmissionRequests.begin(),
      );

      const changed = await submissions.finish({
        userId: adaId,
        id: row.id,
        finishedAt,
        outcome: { status: 'failed', errorCode: 'github_forbidden' },
      });

      expect(changed).toBe(true);
      expect(await submissions.find({ userId: adaId, id: row.id })).toEqual({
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
      const submissions = Submissions.current();
      const { row } = await submissions.begin(
        PullReviewSubmissionRequests.begin(),
      );
      await submissions.finish({
        userId: adaId,
        id: row.id,
        finishedAt,
        outcome: { status: 'failed', errorCode: 'github_forbidden' },
      });

      const again = await submissions.finish({
        userId: adaId,
        id: row.id,
        finishedAt: new Date('2026-12-03T13:00:00.000Z'),
        outcome: submittedOutcome,
      });

      expect(again).toBe(false);
      expect(
        await submissions.find({ userId: adaId, id: row.id }),
      ).toMatchObject({ status: 'failed', githubReviewId: null, finishedAt });
    });

    it('refuses another person’s review and leaves it pending', async () => {
      const submissions = Submissions.current();
      const { row } = await submissions.begin(
        PullReviewSubmissionRequests.begin(),
      );

      const changed = await submissions.finish({
        userId: graceId,
        id: row.id,
        finishedAt,
        outcome: { status: 'failed', errorCode: 'github_forbidden' },
      });

      expect(changed).toBe(false);
      expect(await submissions.find({ userId: adaId, id: row.id })).toEqual(
        row,
      );
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzlePullReviewSubmissionRepository reads',
  () => {
    it('finds a review by id and by key, and answers null when there is none', async () => {
      const submissions = Submissions.current();
      const { row } = await submissions.begin(
        PullReviewSubmissionRequests.begin(),
      );

      expect(await submissions.find({ userId: adaId, id: row.id })).toEqual(
        row,
      );
      expect(
        await submissions.findByKey({
          userId: adaId,
          idempotencyKey: firstKey,
        }),
      ).toEqual(row);
      expect(
        await submissions.findByKey({
          userId: adaId,
          idempotencyKey: secondKey,
        }),
      ).toBeNull();
    });

    it('never answers another person’s review', async () => {
      const submissions = Submissions.current();
      const { row } = await submissions.begin(
        PullReviewSubmissionRequests.begin(),
      );

      expect(
        await submissions.find({ userId: graceId, id: row.id }),
      ).toBeNull();
      expect(
        await submissions.findByKey({
          userId: graceId,
          idempotencyKey: firstKey,
        }),
      ).toBeNull();
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzlePullReviewSubmissionRepository deletions',
  () => {
    it('deletes a person’s reviews with the person', async () => {
      const submissions = Submissions.current();
      const { row } = await submissions.begin(
        PullReviewSubmissionRequests.begin({ userId: graceId }),
      );

      await GithubRecordsDatabase.required(store)
        .database.orm.delete(userTable)
        .where(eq(userTable.id, graceId));

      expect(
        await submissions.find({ userId: graceId, id: row.id }),
      ).toBeNull();
    });

    it('keeps a review when its connection is deleted, with no connection', async () => {
      const submissions = Submissions.current();
      const { row } = await submissions.begin(
        PullReviewSubmissionRequests.begin({
          connectionId: guestId,
          connectionKind: 'guest',
        }),
      );

      await GithubRecordsDatabase.required(store)
        .database.orm.delete(connectionTable)
        .where(eq(connectionTable.id, guestId));

      expect(await submissions.find({ userId: adaId, id: row.id })).toEqual({
        ...row,
        connectionId: null,
      });
    });
  },
);
