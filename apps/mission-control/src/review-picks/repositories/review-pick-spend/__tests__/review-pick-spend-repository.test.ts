import { sql } from 'drizzle-orm';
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
  adaId,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  DrizzleReviewPickSpendRepository,
  type NewReviewPickSpend,
} from '#src/review-picks/repositories/review-pick-spend/review-pick-spend-repository.ts';
import { reviewPickSpendTable } from '#src/review-picks/repositories/review-pick-spend/review-pick-spend-table.ts';
import { SpendDatabase } from '#src/spend/__tests__/support/spend-database.ts';

const databaseUrl = inject('databaseUrl');
let store: SpendDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await SpendDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_review_pick_spend',
    });
  }
});

beforeEach(async () => {
  await store?.database.system.delete(reviewPickSpendTable);
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

const tokens = { input: 1000, cachedInput: 100, output: 200, reasoning: 50 };

class Spending {
  static repository(): DrizzleReviewPickSpendRepository {
    return new DrizzleReviewPickSpendRepository({
      database: SpendDatabase.required(store).database,
    });
  }

  static call(props: Partial<NewReviewPickSpend> = {}): NewReviewPickSpend {
    return {
      userId: adaId,
      pullRequestNodeId: 'PR_1',
      headSha: 'abc123',
      model: 'gpt-test',
      tokens,
      costMicroUsd: 100,
      spentAt: new Date('2026-11-10T00:00:00.000Z'),
      ...props,
    };
  }
}

describe.skipIf(databaseUrl === null)(
  'DrizzleReviewPickSpendRepository',
  () => {
    it('is zero before anything is spent', async () => {
      await expect(
        Spending.repository().spentSince({
          since: new Date('2026-11-01T00:00:00.000Z'),
        }),
      ).resolves.toBe(0);
    });

    it('totals the spend at or after the start of the month', async () => {
      const spend = Spending.repository();
      await spend.record(
        Spending.call({
          costMicroUsd: 900,
          spentAt: new Date('2026-10-31T23:59:59.000Z'),
        }),
      );
      await spend.record(
        Spending.call({
          costMicroUsd: 120,
          spentAt: new Date('2026-11-01T00:00:00.000Z'),
        }),
      );
      await spend.record(
        Spending.call({ pullRequestNodeId: 'PR_2', costMicroUsd: 30 }),
      );

      await expect(
        spend.spentSince({ since: new Date('2026-11-01T00:00:00.000Z') }),
      ).resolves.toBe(150);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleReviewPickSpendRepository records',
  () => {
    it('meters a replayed record once', async () => {
      const spend = Spending.repository();

      await spend.record(Spending.call());
      await spend.record(Spending.call());
      await spend.record(
        Spending.call({ spentAt: new Date('2026-11-10T00:00:01.000Z') }),
      );

      await expect(
        spend.spentSince({ since: new Date('2026-11-01T00:00:00.000Z') }),
      ).resolves.toBe(200);
    });

    it('keeps a deleted person’s spend counting toward the month', async () => {
      const spend = Spending.repository();
      await spend.record(Spending.call({ userId: graceId, costMicroUsd: 77 }));

      await SpendDatabase.required(store).database.system.execute(
        sql`delete from "user" where id = ${graceId}`,
      );

      await expect(
        spend.spentSince({ since: new Date('2026-11-01T00:00:00.000Z') }),
      ).resolves.toBe(77);
    });

    it('deletes spend strictly before the cutoff and leaves the month’s total alone', async () => {
      const spend = Spending.repository();
      for (const [index, spentAt] of [
        '2026-09-30T23:59:59.000Z',
        '2026-10-01T00:00:00.000Z',
        '2026-11-05T00:00:00.000Z',
      ].entries()) {
        await spend.record(
          Spending.call({
            pullRequestNodeId: `PR_${index}`,
            costMicroUsd: 5,
            spentAt: new Date(spentAt),
          }),
        );
      }

      await expect(
        spend.deleteSpentBefore({
          cutoff: new Date('2026-10-01T00:00:00.000Z'),
        }),
      ).resolves.toBe(1);
      await expect(
        spend.spentSince({ since: new Date('2026-11-01T00:00:00.000Z') }),
      ).resolves.toBe(5);
      await expect(
        spend.spentSince({ since: new Date('2026-01-01T00:00:00.000Z') }),
      ).resolves.toBe(10);
    });
  },
);
