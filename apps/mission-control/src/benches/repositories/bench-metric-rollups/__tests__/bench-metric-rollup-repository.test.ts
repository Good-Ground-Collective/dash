import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { BenchFixtures } from '#src/benches/__tests__/support/bench-fixtures.ts';
import { otherWorkspaceId } from '#src/agents/__tests__/support/agent-records-database.ts';
import {
  benchIds,
  BenchKeys,
  BenchRecordsDatabase,
} from '#src/benches/__tests__/support/bench-records-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: BenchRecordsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await BenchRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_bench_metric_rollup_repository',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

const wholeYear = {
  from: new Date('2026-01-01T00:00:00.000Z'),
  until: new Date('2027-01-01T00:00:00.000Z'),
};

const withDatabase = describe.skipIf(databaseUrl === null);

withDatabase('DrizzleBenchMetricRollupRepository', () => {
  it('writes the average and maximum of each metric for a finished window and leaves the open one', async () => {
    const { samples, rollups } = BenchRecordsDatabase.required(store);
    await samples.record({
      ...BenchKeys.of(benchIds.studioMac),
      sample: BenchFixtures.sample('2026-11-30T12:01:00.000Z', {
        cpuPercent: 20,
        network: { bytesIn: 100, bytesOut: 10 },
      }),
    });
    await samples.record({
      ...BenchKeys.of(benchIds.studioMac),
      sample: BenchFixtures.sample('2026-11-30T12:04:59.000Z', {
        cpuPercent: 60,
        network: { bytesIn: 300, bytesOut: 30 },
      }),
    });
    await samples.record({
      ...BenchKeys.of(benchIds.studioMac),
      sample: BenchFixtures.sample('2026-11-30T12:05:00.000Z'),
    });

    const written = await rollups.rollUpFinished({
      before: new Date('2026-11-30T12:05:00.000Z'),
      rolledUpAt: new Date('2026-11-30T12:05:00.000Z'),
    });

    expect(written).toBe(1);
    expect(
      await rollups.listStartingBetween({
        workspaceId: foundingWorkspaceId,
        benchId: 'studio-mac',
        from: wholeYear.from,
        before: wholeYear.until,
      }),
    ).toEqual([
      {
        bucketStart: '2026-11-30T12:00:00.000Z',
        sampleCount: 2,
        cpuPercent: { average: 40, maximum: 60 },
        memoryUsedBytes: { average: 8_000_000_000, maximum: 8_000_000_000 },
        diskUsedBytes: { average: 50_000_000_000, maximum: 50_000_000_000 },
        networkBytesIn: { average: 200, maximum: 300 },
        networkBytesOut: { average: 20, maximum: 30 },
      },
    ]);
  });
});

withDatabase('DrizzleBenchMetricRollupRepository benches', () => {
  it('rolls each bench up on its own', async () => {
    const { samples, rollups } = BenchRecordsDatabase.required(store);
    await samples.record({
      ...BenchKeys.of(benchIds.studioMac),
      sample: BenchFixtures.sample('2026-11-30T12:01:00.000Z', {
        cpuPercent: 10,
      }),
    });
    await samples.record({
      ...BenchKeys.of(benchIds.otherMac),
      sample: BenchFixtures.sample('2026-11-30T12:01:00.000Z', {
        cpuPercent: 90,
      }),
    });

    await rollups.rollUpFinished({
      before: new Date('2026-11-30T12:05:00.000Z'),
      rolledUpAt: new Date('2026-11-30T12:05:00.000Z'),
    });

    const other = await rollups.listStartingBetween({
      workspaceId: foundingWorkspaceId,
      benchId: 'other-mac',
      from: wholeYear.from,
      before: wholeYear.until,
    });
    expect(other).toMatchObject([
      { sampleCount: 1, cpuPercent: { average: 90 } },
    ]);
  });
});

withDatabase('DrizzleBenchMetricRollupRepository late samples', () => {
  it('rewrites a window already rolled up when a late sample lands in it, and nothing else', async () => {
    const { samples, rollups } = BenchRecordsDatabase.required(store);
    await samples.record({
      ...BenchKeys.of(benchIds.studioMac),
      sample: BenchFixtures.sample('2026-11-30T12:01:00.000Z', {
        cpuPercent: 20,
      }),
    });
    await rollups.rollUpFinished({
      before: new Date('2026-11-30T12:05:00.000Z'),
      rolledUpAt: new Date('2026-11-30T12:05:00.000Z'),
    });
    await samples.record({
      ...BenchKeys.of(benchIds.studioMac),
      sample: BenchFixtures.sample('2026-11-30T12:03:00.000Z', {
        cpuPercent: 80,
      }),
    });

    const written = await rollups.rollUpFinished({
      before: new Date('2026-11-30T12:10:00.000Z'),
      rolledUpAt: new Date('2026-11-30T12:10:00.000Z'),
    });
    const again = await rollups.rollUpFinished({
      before: new Date('2026-11-30T12:15:00.000Z'),
      rolledUpAt: new Date('2026-11-30T12:15:00.000Z'),
    });

    expect(written).toBe(1);
    expect(again).toBe(0);
    expect(
      await rollups.listStartingBetween({
        workspaceId: foundingWorkspaceId,
        benchId: 'studio-mac',
        from: wholeYear.from,
        before: wholeYear.until,
      }),
    ).toMatchObject([
      { sampleCount: 2, cpuPercent: { average: 50, maximum: 80 } },
    ]);
  });
});

withDatabase('DrizzleBenchMetricRollupRepository pruning', () => {
  it('deletes rollups of windows that started before the cutoff, keeping one that starts at it', async () => {
    const { samples, rollups } = BenchRecordsDatabase.required(store);
    for (const sampledAt of [
      '2026-09-01T11:59:00.000Z',
      '2026-09-01T12:00:00.000Z',
    ]) {
      await samples.record({
        ...BenchKeys.of(benchIds.studioMac),
        sample: BenchFixtures.sample(sampledAt),
      });
    }
    await rollups.rollUpFinished({
      before: new Date('2026-09-02T00:00:00.000Z'),
      rolledUpAt: new Date('2026-09-02T00:00:00.000Z'),
    });

    const deleted = await rollups.deleteStartingBefore({
      cutoff: new Date('2026-09-01T12:00:00.000Z'),
    });

    expect(deleted).toBe(1);
    expect(
      (
        await rollups.listStartingBetween({
          workspaceId: foundingWorkspaceId,
          benchId: 'studio-mac',
          from: wholeYear.from,
          before: wholeYear.until,
        })
      ).map((rollup) => rollup.bucketStart),
    ).toEqual(['2026-09-01T12:00:00.000Z']);
  });
});

withDatabase('DrizzleBenchMetricRollupRepository across workspaces', () => {
  it('lists only the rollups of the workspace’s own bench when two share a bench id', async () => {
    const records = BenchRecordsDatabase.required(store);
    await records.pairNeighbourStudioMac();
    for (const [principalId, cpuPercent] of [
      [benchIds.studioMac, 10],
      [benchIds.neighbourStudioMac, 90],
    ] as const) {
      await records.samples.record({
        ...BenchKeys.of(principalId),
        sample: BenchFixtures.sample('2026-11-30T12:01:00.000Z', {
          cpuPercent,
        }),
      });
    }
    await records.rollups.rollUpFinished({
      before: new Date('2026-11-30T12:05:00.000Z'),
      rolledUpAt: new Date('2026-11-30T12:05:00.000Z'),
    });

    const [founding, neighbour] = await Promise.all(
      [foundingWorkspaceId, otherWorkspaceId].map((workspaceId) =>
        records.rollups.listStartingBetween({
          workspaceId,
          benchId: 'studio-mac',
          from: wholeYear.from,
          before: wholeYear.until,
        }),
      ),
    );

    expect(founding).toMatchObject([{ cpuPercent: { average: 10 } }]);
    expect(neighbour).toMatchObject([{ cpuPercent: { average: 90 } }]);
  });
});
