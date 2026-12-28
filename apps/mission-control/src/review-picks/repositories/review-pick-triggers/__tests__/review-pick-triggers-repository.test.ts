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

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import {
  adaId,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { DrizzleReviewPickTriggersRepository } from '#src/review-picks/repositories/review-pick-triggers/review-pick-triggers-repository.ts';
import { SpendDatabase } from '#src/spend/__tests__/support/spend-database.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const databaseUrl = inject('databaseUrl');
const workspaceId = 'f0000000-0000-4000-8000-00000000000a';
const otherId = 'f0000000-0000-4000-8000-00000000000b';
const requestedAt = new Date('2026-12-04T09:00:00.000Z');
let store: SpendDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await SpendDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_review_pick_triggers',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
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

class Triggers {
  static repository(): DrizzleReviewPickTriggersRepository {
    return new DrizzleReviewPickTriggersRepository({
      database: SpendDatabase.required(store).database,
    });
  }
}

describe.skipIf(databaseUrl === null)(
  'DrizzleReviewPickTriggersRepository',
  () => {
    it('answers every pull request the first time and none the second', async () => {
      const repository = Triggers.repository();

      await expect(
        repository.recordFirst({
          userId: adaId,
          workspaceId,
          nodeIds: ['PR_1', 'PR_2'],
          requestedAt,
        }),
      ).resolves.toEqual(['PR_1', 'PR_2']);
      await expect(
        repository.recordFirst({
          userId: adaId,
          workspaceId,
          nodeIds: ['PR_1', 'PR_2'],
          requestedAt,
        }),
      ).resolves.toEqual([]);
    });

    it('answers only the pull requests it had not recorded for the person', async () => {
      const repository = Triggers.repository();
      await repository.recordFirst({
        userId: adaId,
        workspaceId,
        nodeIds: ['PR_1'],
        requestedAt,
      });

      await expect(
        repository.recordFirst({
          userId: adaId,
          workspaceId,
          nodeIds: ['PR_1', 'PR_3'],
          requestedAt,
        }),
      ).resolves.toEqual(['PR_3']);
    });

    it('records each person separately', async () => {
      const repository = Triggers.repository();
      await repository.recordFirst({
        userId: adaId,
        workspaceId,
        nodeIds: ['PR_1'],
        requestedAt,
      });

      await expect(
        repository.recordFirst({
          userId: graceId,
          workspaceId,
          nodeIds: ['PR_1'],
          requestedAt,
        }),
      ).resolves.toEqual(['PR_1']);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleReviewPickTriggersRepository edges',
  () => {
    it('answers nothing for no pull requests', async () => {
      await expect(
        Triggers.repository().recordFirst({
          userId: adaId,
          workspaceId,
          nodeIds: [],
          requestedAt,
        }),
      ).resolves.toEqual([]);
    });

    it('forgets a person’s triggers when the person is deleted', async () => {
      const { system } = SpendDatabase.required(store).database;
      await Triggers.repository().recordFirst({
        userId: adaId,
        workspaceId,
        nodeIds: ['PR_1'],
        requestedAt,
      });

      await system.delete(userTable).where(sql`${userTable.id} = ${adaId}`);

      const rows = await system.execute(
        sql`select count(*)::int as total from review_pick_trigger`,
      );
      expect(rows.rows[0]).toEqual({ total: 0 });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleReviewPickTriggersRepository across workspaces',
  () => {
    it('records each workspace separately', async () => {
      const repository = Triggers.repository();
      await repository.recordFirst({
        userId: adaId,
        workspaceId,
        nodeIds: ['PR_1'],
        requestedAt,
      });

      await expect(
        repository.recordFirst({
          userId: adaId,
          workspaceId: otherId,
          nodeIds: ['PR_1'],
          requestedAt,
        }),
      ).resolves.toEqual(['PR_1']);
    });
  },
);
