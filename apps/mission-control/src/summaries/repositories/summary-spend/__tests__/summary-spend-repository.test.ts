import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';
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
import { SummariesDatabase } from '#src/summaries/__tests__/support/summaries-database.ts';

const databaseUrl = inject('databaseUrl');
let store: SummariesDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await SummariesDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_summary_spend',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

const workspaceId = foundingWorkspaceId;
const awayId = 'f0000000-0000-4000-8000-00000000000b';
const tokens = { input: 1000, cachedInput: 0, output: 200, reasoning: 0 };

describe.skipIf(databaseUrl === null)('DrizzleSummarySpendRepository', () => {
  it('totals the spend at or after the start of the month, failed attempts included', async () => {
    const { spend } = SummariesDatabase.required(store);
    const spendAt = (
      spentAt: string,
      costMicroUsd: number,
      status: 'written' | 'failed',
    ) =>
      spend.record({
        workspaceId: foundingWorkspaceId,
        userId: adaId,
        status,
        model: 'gpt-test',
        tokens,
        costMicroUsd,
        spentAt: new Date(spentAt),
      });
    await spendAt('2026-10-31T23:59:59.000Z', 900, 'written');
    await spendAt('2026-11-01T00:00:00.000Z', 120, 'written');
    await spendAt('2026-11-15T12:00:00.000Z', 30, 'failed');

    await expect(
      spend.spentSince({
        workspaceId,
        since: new Date('2026-11-01T00:00:00.000Z'),
      }),
    ).resolves.toBe(150);
  });
});

describe.skipIf(databaseUrl === null)(
  'DrizzleSummarySpendRepository pruning',
  () => {
    it('deletes spend strictly before the cutoff and leaves the month’s total alone', async () => {
      const { spend } = SummariesDatabase.required(store);
      for (const spentAt of [
        '2026-09-30T23:59:59.000Z',
        '2026-10-01T00:00:00.000Z',
        '2026-11-05T00:00:00.000Z',
      ]) {
        await spend.record({
          workspaceId: foundingWorkspaceId,
          userId: adaId,
          status: 'written',
          model: null,
          tokens,
          costMicroUsd: 5,
          spentAt: new Date(spentAt),
        });
      }

      await expect(
        spend.deleteSpentBefore({
          workspaceId,
          cutoff: new Date('2026-10-01T00:00:00.000Z'),
        }),
      ).resolves.toBe(1);
      await expect(
        spend.spentSince({
          workspaceId,
          since: new Date('2026-11-01T00:00:00.000Z'),
        }),
      ).resolves.toBe(5);
      await expect(
        spend.spentSince({
          workspaceId,
          since: new Date('2026-01-01T00:00:00.000Z'),
        }),
      ).resolves.toBe(10);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleSummarySpendRepository totals',
  () => {
    it('is zero before anything is spent', async () => {
      const { spend } = SummariesDatabase.required(store);

      await expect(
        spend.spentSince({
          workspaceId,
          since: new Date('2026-11-01T00:00:00.000Z'),
        }),
      ).resolves.toBe(0);
    });

    it('keeps a deleted person’s spend counting toward the month', async () => {
      const { spend, database } = SummariesDatabase.required(store);
      await spend.record({
        workspaceId: foundingWorkspaceId,
        userId: graceId,
        status: 'written',
        model: null,
        tokens,
        costMicroUsd: 77,
        spentAt: new Date('2026-11-10T00:00:00.000Z'),
      });

      await database.system.execute(
        sql`delete from "user" where id = ${graceId}`,
      );

      await expect(
        spend.spentSince({
          workspaceId,
          since: new Date('2026-11-01T00:00:00.000Z'),
        }),
      ).resolves.toBe(77);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleSummarySpendRepository across workspaces',
  () => {
    it('totals and prunes only the workspace it is asked about', async () => {
      const { spend, database } = SummariesDatabase.required(store);
      await database.system
        .insert(workspaceTable)
        .values({ id: awayId, name: 'Away' })
        .onConflictDoNothing();
      for (const [owner, costMicroUsd] of [
        [workspaceId, 5],
        [awayId, 7],
      ] as const) {
        await spend.record({
          workspaceId: owner,
          userId: adaId,
          status: 'written',
          model: null,
          tokens,
          costMicroUsd,
          spentAt: new Date('2026-11-10T00:00:00.000Z'),
        });
      }
      const since = new Date('2026-11-01T00:00:00.000Z');

      await expect(
        spend.spentSince({ workspaceId: awayId, since }),
      ).resolves.toBe(7);
      await expect(spend.spentAcrossWorkspaces({ since })).resolves.toBe(12);
      await expect(
        spend.deleteSpentBefore({
          workspaceId: awayId,
          cutoff: new Date('2026-12-01T00:00:00.000Z'),
        }),
      ).resolves.toBe(1);
      await expect(spend.spentSince({ workspaceId, since })).resolves.toBe(5);
    });
  },
);
