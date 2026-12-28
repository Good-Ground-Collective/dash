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
  graceId,
  guestId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import {
  asAda,
  asGrace,
  finishedAt,
  PullReviewSubmissionRequests,
} from '#src/github-feed/repositories/pull-review-submissions/__tests__/support/pull-review-submission-requests.ts';
import { PullReviewSubmissionRepositoryHarness } from '#src/github-feed/repositories/pull-review-submissions/__tests__/support/pull-review-submission-repository-harness.ts';
import { githubPullReviewSubmissionTable } from '#src/github-feed/repositories/pull-review-submissions/pull-review-submissions-table.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_pull_review_table',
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
  'githubPullReviewSubmissionTable constraints and deletions',
  () => {
    it('rejects a submitted review with no GitHub review id', async () => {
      const { row } =
        await PullReviewSubmissionRepositoryHarness.withBegun(store);

      await expect(
        GithubRecordsDatabase.required(store)
          .database.system.update(githubPullReviewSubmissionTable)
          .set({ status: 'submitted', finishedAt })
          .where(eq(githubPullReviewSubmissionTable.id, row.id)),
      ).rejects.toMatchObject({
        cause: { constraint: 'github_pull_review_submission_outcome_check' },
      });
    });

    it('deletes a person’s reviews with the person', async () => {
      const submissions = PullReviewSubmissionRepositoryHarness.over(store);
      const { row } = await submissions.begin(
        PullReviewSubmissionRequests.begin({ userId: graceId }),
      );

      await GithubRecordsDatabase.required(store)
        .database.system.delete(userTable)
        .where(eq(userTable.id, graceId));

      expect(
        await submissions.find({
          ...asGrace,
          id: row.id,
        }),
      ).toBeNull();
    });

    it('keeps a review when its connection is deleted, with no connection', async () => {
      const submissions = PullReviewSubmissionRepositoryHarness.over(store);
      const { row } = await submissions.begin(
        PullReviewSubmissionRequests.begin({
          connectionId: guestId,
          connectionKind: 'guest',
        }),
      );

      await GithubRecordsDatabase.required(store)
        .database.system.delete(connectionTable)
        .where(eq(connectionTable.id, guestId));

      expect(
        await submissions.find({
          ...asAda,
          id: row.id,
        }),
      ).toEqual({
        ...row,
        connectionId: null,
      });
    });
  },
);
