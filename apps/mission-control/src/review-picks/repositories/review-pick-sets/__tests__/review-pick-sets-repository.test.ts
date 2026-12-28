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

import type { ReviewPickSet } from '#src/review-picks/contracts/review-pick-set.ts';
import { ReviewPickDiffs } from '#src/review-picks/__tests__/support/review-pick-diffs.ts';
import { DrizzleReviewPickSetsRepository } from '#src/review-picks/repositories/review-pick-sets/review-pick-sets-repository.ts';
import { reviewPickSetTable } from '#src/review-picks/repositories/review-pick-sets/review-pick-sets-table.ts';
import { ReviewPickInput } from '#src/review-picks/services/review-pick-input/review-pick-input.ts';
import { ReviewPickValidation } from '#src/review-picks/services/review-pick-validation/review-pick-validation.ts';
import { SpendDatabase } from '#src/spend/__tests__/support/spend-database.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const databaseUrl = inject('databaseUrl');
const workspaceId = 'f0000000-0000-4000-8000-00000000000a';
const otherId = 'f0000000-0000-4000-8000-00000000000b';
let store: SpendDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await SpendDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_review_pick_sets',
    });
  }
});

beforeEach(async () => {
  await store?.database.system.delete(reviewPickSetTable);
  await store?.database.system
    .insert(workspaceTable)
    .values([
      { id: workspaceId, name: 'Storefront' },
      { id: otherId, name: 'Warehouse' },
    ])
    .onConflictDoNothing();
});

afterAll(async () => {
  await store?.close();
});

class PickSets {
  static repository(): DrizzleReviewPickSetsRepository {
    return new DrizzleReviewPickSetsRepository({
      database: SpendDatabase.required(store).database,
    });
  }

  static stored(props: Partial<ReviewPickSet> = {}) {
    return { workspaceId, set: PickSets.set(props) };
  }

  static set(props: Partial<ReviewPickSet> = {}): ReviewPickSet {
    return {
      nodeId: 'PR_kwDOacme1',
      headSha: 'abc123',
      status: 'picked',
      picks: [
        {
          path: 'src/cart.ts',
          hunkId: 'src/cart.ts@-10,1+10,1',
          header: '@@ -10,1 +10,1 @@',
          newStart: 10,
          newEnd: 10,
          reason: 'Charges before checking stock.',
          lines: [{ kind: 'added', text: 'const total = 0;' }],
          moreLines: 0,
        },
      ],
      truncated: false,
      dropped: 1,
      model: 'gpt-test',
      failure: null,
      pickedAt: new Date('2026-11-26T12:00:00.000Z'),
      ...props,
    };
  }
}

describe.skipIf(databaseUrl === null)('DrizzleReviewPickSetsRepository', () => {
  it('has nothing for a pull request that was never picked', async () => {
    await expect(
      PickSets.repository().latest({ workspaceId, nodeId: 'PR_none' }),
    ).resolves.toBeNull();
  });

  it('gives back the stored set, picks and all', async () => {
    const repository = PickSets.repository();

    await repository.store(PickSets.stored());

    await expect(
      repository.latest({ workspaceId, nodeId: 'PR_kwDOacme1' }),
    ).resolves.toEqual(PickSets.set());
  });

  it('keeps the newer run when an older run is stored late', async () => {
    const repository = PickSets.repository();
    await repository.store(
      PickSets.stored({
        headSha: 'def456',
        pickedAt: new Date('2026-11-27T09:00:00.000Z'),
      }),
    );

    await repository.store(PickSets.stored());

    await expect(
      repository.latest({ workspaceId, nodeId: 'PR_kwDOacme1' }),
    ).resolves.toMatchObject({ headSha: 'def456' });
  });
});

describe.skipIf(databaseUrl === null)(
  'DrizzleReviewPickSetsRepository storing',
  () => {
    it('replaces the row when a new run is stored', async () => {
      const repository = PickSets.repository();
      await repository.store(PickSets.stored());

      await repository.store(
        PickSets.stored({
          headSha: 'def456',
          status: 'failed',
          picks: [],
          dropped: 0,
          failure: 'refused',
          pickedAt: new Date('2026-11-27T09:00:00.000Z'),
        }),
      );

      await expect(
        repository.latest({ workspaceId, nodeId: 'PR_kwDOacme1' }),
      ).resolves.toMatchObject({
        headSha: 'def456',
        status: 'failed',
        picks: [],
        failure: 'refused',
        pickedAt: new Date('2026-11-27T09:00:00.000Z'),
      });
      const rows = await SpendDatabase.required(store).database.system.execute(
        sql`select count(*)::int as total from review_pick_set`,
      );
      expect(rows.rows[0]).toEqual({ total: 1 });
    });

    it('keeps one set for each pull request', async () => {
      const repository = PickSets.repository();

      await repository.store(PickSets.stored());
      await repository.store(
        PickSets.stored({
          nodeId: 'PR_kwDOacme2',
          status: 'empty',
          picks: [],
          dropped: 0,
          model: null,
        }),
      );

      await expect(
        repository.latest({ workspaceId, nodeId: 'PR_kwDOacme1' }),
      ).resolves.toMatchObject({
        status: 'picked',
      });
      await expect(
        repository.latest({ workspaceId, nodeId: 'PR_kwDOacme2' }),
      ).resolves.toMatchObject({
        status: 'empty',
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleReviewPickSetsRepository text',
  () => {
    it('stores a set built from text that held NUL characters', async () => {
      const repository = PickSets.repository();
      const { refs } = ReviewPickInput.from({
        pull: { title: 'Tidy the cart', repository: 'acme-labs/storefront' },
        diff: ReviewPickDiffs.diff([
          ReviewPickDiffs.file('src/cart.ts', [
            ReviewPickDiffs.hunk({
              lines: [ReviewPickDiffs.line('const a\u0000 = 1;')],
            }),
          ]),
        ]),
        maxBytes: 120_000,
      });
      const { picks } = ReviewPickValidation.keep({
        answer: { picks: [{ ref: 'h1', reason: 'Skips\u0000 a guard.' }] },
        refs,
      });

      await repository.store(PickSets.stored({ picks }));

      await expect(
        repository.latest({ workspaceId, nodeId: 'PR_kwDOacme1' }),
      ).resolves.toMatchObject({
        picks: [
          { reason: 'Skips a guard.', lines: [{ text: 'const a = 1;' }] },
        ],
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleReviewPickSetsRepository across workspaces',
  () => {
    it('keeps each workspace its own set of the same pull request', async () => {
      const repository = PickSets.repository();
      await repository.store(PickSets.stored());

      await expect(
        repository.latest({ workspaceId: otherId, nodeId: 'PR_kwDOacme1' }),
      ).resolves.toBeNull();

      await repository.store({
        workspaceId: otherId,
        set: PickSets.set({
          headSha: 'def456',
          pickedAt: new Date('2026-11-27T09:00:00.000Z'),
        }),
      });

      await expect(
        repository.latest({ workspaceId, nodeId: 'PR_kwDOacme1' }),
      ).resolves.toEqual(PickSets.set());
    });
  },
);
