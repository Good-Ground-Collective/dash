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
import {
  benchIds,
  BenchRecordsDatabase,
} from '#src/benches/__tests__/support/bench-records-database.ts';
import { BenchReportRetentionWorkflows } from '#src/benches/services/bench-report-retention-workflows/bench-report-retention-workflows.ts';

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

const wholeDay = {
  from: new Date('2026-01-01T00:00:00.000Z'),
  until: new Date('2027-01-01T00:00:00.000Z'),
};

const withDatabase = describe.skipIf(databaseUrl === null);

withDatabase('DrizzleBenchMetricRollupRepository', () => {
  it('writes the average and maximum of each metric for a finished window and leaves the open one', async () => {
    const { samples, rollups } = BenchRecordsDatabase.required(store);
    await samples.record({
      principalId: benchIds.studioMac,
      sample: BenchFixtures.sample('2026-11-30T12:01:00.000Z', {
        cpuPercent: 20,
        network: { bytesIn: 100, bytesOut: 10 },
      }),
    });
    await samples.record({
      principalId: benchIds.studioMac,
      sample: BenchFixtures.sample('2026-11-30T12:04:59.000Z', {
        cpuPercent: 60,
        network: { bytesIn: 300, bytesOut: 30 },
      }),
    });
    await samples.record({
      principalId: benchIds.studioMac,
      sample: BenchFixtures.sample('2026-11-30T12:05:00.000Z'),
    });

    const written = await rollups.rollUpFinished({
      before: new Date('2026-11-30T12:05:00.000Z'),
      rolledUpAt: new Date('2026-11-30T12:05:00.000Z'),
    });

    expect(written).toBe(1);
    expect(
      await rollups.listStartingBetween({
        benchId: 'studio-mac',
        from: wholeDay.from,
        before: wholeDay.until,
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
      principalId: benchIds.studioMac,
      sample: BenchFixtures.sample('2026-11-30T12:01:00.000Z', {
        cpuPercent: 10,
      }),
    });
    await samples.record({
      principalId: benchIds.otherMac,
      sample: BenchFixtures.sample('2026-11-30T12:01:00.000Z', {
        cpuPercent: 90,
      }),
    });

    await rollups.rollUpFinished({
      before: new Date('2026-11-30T12:05:00.000Z'),
      rolledUpAt: new Date('2026-11-30T12:05:00.000Z'),
    });

    const other = await rollups.listStartingBetween({
      benchId: 'other-mac',
      from: wholeDay.from,
      before: wholeDay.until,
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
      principalId: benchIds.studioMac,
      sample: BenchFixtures.sample('2026-11-30T12:01:00.000Z', {
        cpuPercent: 20,
      }),
    });
    await rollups.rollUpFinished({
      before: new Date('2026-11-30T12:05:00.000Z'),
      rolledUpAt: new Date('2026-11-30T12:05:00.000Z'),
    });
    await samples.record({
      principalId: benchIds.studioMac,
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
        benchId: 'studio-mac',
        from: wholeDay.from,
        before: wholeDay.until,
      }),
    ).toMatchObject([
      { sampleCount: 2, cpuPercent: { average: 50, maximum: 80 } },
    ]);
  });
});

withDatabase('DrizzleBenchMetricRollupRepository retention', () => {
  it('keeps samples at full detail for 48 hours and rollups for 90 days, and nothing older', async () => {
    const { samples, rollups } = BenchRecordsDatabase.required(store);
    const workflows = new BenchReportRetentionWorkflows({ samples, rollups });
    const taken = [
      '2026-08-30T12:01:00.000Z',
      '2026-09-01T12:01:00.000Z',
      '2026-11-28T11:59:00.000Z',
      '2026-11-28T12:01:00.000Z',
    ];
    for (const sampledAt of taken) {
      await samples.record({
        principalId: benchIds.studioMac,
        sample: BenchFixtures.sample(sampledAt),
      });
    }

    await workflows.run({ now: new Date('2026-11-30T12:00:00.000Z') });

    expect(
      (await samples.listBetween({ benchId: 'studio-mac', ...wholeDay })).map(
        (sample) => sample.sampledAt,
      ),
    ).toEqual(['2026-11-28T12:01:00.000Z']);
    expect(
      (
        await rollups.listStartingBetween({
          benchId: 'studio-mac',
          from: wholeDay.from,
          before: wholeDay.until,
        })
      ).map((rollup) => rollup.bucketStart),
    ).toEqual([
      '2026-09-01T12:00:00.000Z',
      '2026-11-28T11:55:00.000Z',
      '2026-11-28T12:00:00.000Z',
    ]);
  });
});
