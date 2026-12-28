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
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { githubReviewSnoozeTable } from '#src/github-feed/repositories/review-snoozes/review-snoozes-table.ts';
import { DrizzleReviewSnoozeRepository } from '#src/github-feed/repositories/review-snoozes/review-snooze-repository.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

const now = new Date('2026-11-26T12:00:00.000Z');
const later = new Date('2026-11-27T12:00:00.000Z');
const earlier = new Date('2026-11-26T11:00:00.000Z');

class Repositories {
  static current(): DrizzleReviewSnoozeRepository {
    return new DrizzleReviewSnoozeRepository({
      database: GithubRecordsDatabase.required(store).database,
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_review_snoozes',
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

describe.skipIf(databaseUrl === null)('DrizzleReviewSnoozeRepository', () => {
  it('replaces the earlier snooze of a pull request', async () => {
    const snoozes = Repositories.current();
    await snoozes.snooze({
      userId: adaId,
      pullRequestId: 'PR_1',
      headSha: 'sha1',
      until: later,
      snoozedAt: now,
    });

    await snoozes.snooze({
      userId: adaId,
      pullRequestId: 'PR_1',
      headSha: 'sha2',
      until: new Date('2026-11-28T12:00:00.000Z'),
      snoozedAt: now,
    });

    expect(await snoozes.activeFor({ userId: adaId, now })).toEqual([
      {
        pullRequestId: 'PR_1',
        headSha: 'sha2',
        until: new Date('2026-11-28T12:00:00.000Z'),
      },
    ]);
  });

  it('keeps each person’s snoozes to that person', async () => {
    const snoozes = Repositories.current();
    await snoozes.snooze({
      userId: adaId,
      pullRequestId: 'PR_1',
      headSha: 'sha1',
      until: later,
      snoozedAt: now,
    });
    await snoozes.snooze({
      userId: graceId,
      pullRequestId: 'PR_1',
      headSha: 'sha9',
      until: later,
      snoozedAt: now,
    });

    const byAda = await snoozes.activeFor({ userId: adaId, now });
    const byGrace = await snoozes.activeFor({ userId: graceId, now });

    expect(byAda.map(({ headSha }) => headSha)).toEqual(['sha1']);
    expect(byGrace.map(({ headSha }) => headSha)).toEqual(['sha9']);
  });
});

describe.skipIf(databaseUrl === null)(
  'DrizzleReviewSnoozeRepository reads',
  () => {
    it('deletes the person’s ended snoozes when it reads, and no one else’s', async () => {
      const snoozes = Repositories.current();
      await snoozes.snooze({
        userId: adaId,
        pullRequestId: 'PR_1',
        headSha: 'sha1',
        until: earlier,
        snoozedAt: now,
      });
      await snoozes.snooze({
        userId: adaId,
        pullRequestId: 'PR_2',
        headSha: 'sha2',
        until: later,
        snoozedAt: now,
      });
      await snoozes.snooze({
        userId: graceId,
        pullRequestId: 'PR_1',
        headSha: 'sha1',
        until: earlier,
        snoozedAt: now,
      });

      const active = await snoozes.activeFor({ userId: adaId, now });
      const removedForAda = await snoozes.unsnooze({
        userId: adaId,
        pullRequestId: 'PR_1',
      });
      const removedForGrace = await snoozes.unsnooze({
        userId: graceId,
        pullRequestId: 'PR_1',
      });

      expect(active.map(({ pullRequestId }) => pullRequestId)).toEqual([
        'PR_2',
      ]);
      expect(removedForAda).toBe(false);
      expect(removedForGrace).toBe(true);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleReviewSnoozeRepository removals',
  () => {
    it('says whether it removed a snooze, and only the person’s own', async () => {
      const snoozes = Repositories.current();
      await snoozes.snooze({
        userId: adaId,
        pullRequestId: 'PR_1',
        headSha: 'sha1',
        until: later,
        snoozedAt: now,
      });

      const byGrace = await snoozes.unsnooze({
        userId: graceId,
        pullRequestId: 'PR_1',
      });
      const byAda = await snoozes.unsnooze({
        userId: adaId,
        pullRequestId: 'PR_1',
      });
      const again = await snoozes.unsnooze({
        userId: adaId,
        pullRequestId: 'PR_1',
      });

      expect([byGrace, byAda, again]).toEqual([false, true, false]);
    });

    it('deletes a person’s snoozes with the person', async () => {
      const snoozes = Repositories.current();
      await snoozes.snooze({
        userId: graceId,
        pullRequestId: 'PR_1',
        headSha: 'sha1',
        until: later,
        snoozedAt: now,
      });

      await GithubRecordsDatabase.required(store)
        .database.system.delete(userTable)
        .where(eq(userTable.id, graceId));

      expect(await snoozes.activeFor({ userId: graceId, now })).toEqual([]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleReviewSnoozeRepository forgetting moved snoozes',
  () => {
    it('deletes a snooze only at the head it names, and only the person’s own', async () => {
      const snoozes = Repositories.current();
      const snooze = { until: later, snoozedAt: now };
      await snoozes.snooze({
        userId: adaId,
        pullRequestId: 'PR_1',
        headSha: 'old',
        ...snooze,
      });
      await snoozes.snooze({
        userId: adaId,
        pullRequestId: 'PR_2',
        headSha: 'new',
        ...snooze,
      });
      await snoozes.snooze({
        userId: adaId,
        pullRequestId: 'PR_3',
        headSha: 'old',
        ...snooze,
      });
      await snoozes.snooze({
        userId: graceId,
        pullRequestId: 'PR_1',
        headSha: 'old',
        ...snooze,
      });

      await snoozes.forgetMoved({
        userId: adaId,
        snoozes: [
          { pullRequestId: 'PR_1', headSha: 'old' },
          { pullRequestId: 'PR_2', headSha: 'old' },
        ],
      });
      await snoozes.forgetMoved({ userId: adaId, snoozes: [] });

      const byAda = await snoozes.activeFor({ userId: adaId, now });
      const byGrace = await snoozes.activeFor({ userId: graceId, now });
      expect(byAda.map(({ pullRequestId }) => pullRequestId)).toEqual([
        'PR_2',
        'PR_3',
      ]);
      expect(byGrace).toHaveLength(1);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleReviewSnoozeRepository snooze times',
  () => {
    it('records when the person snoozed on insert and on replace', async () => {
      const snoozes = Repositories.current();
      await snoozes.snooze({
        userId: adaId,
        pullRequestId: 'PR_1',
        headSha: 'sha1',
        until: later,
        snoozedAt: earlier,
      });
      await snoozes.snooze({
        userId: adaId,
        pullRequestId: 'PR_1',
        headSha: 'sha2',
        until: later,
        snoozedAt: now,
      });

      const [row] = await GithubRecordsDatabase.required(store)
        .database.system.select({
          snoozedAt: githubReviewSnoozeTable.snoozedAt,
        })
        .from(githubReviewSnoozeTable);

      expect(row?.snoozedAt).toEqual(now);
    });
  },
);
