import { asc } from 'drizzle-orm';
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
import { BenchMetricSampleRows } from '#src/benches/repositories/bench-metric-samples/bench-metric-sample-rows.ts';
import { benchMetricSampleTable } from '#src/benches/repositories/bench-metric-samples/bench-metric-samples-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: BenchRecordsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await BenchRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_bench_metric_sample_repository',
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

withDatabase('DrizzleBenchMetricSampleRepository', () => {
  it('stores a sample taken at the same time once, and keeps the first', async () => {
    const { samples } = BenchRecordsDatabase.required(store);
    const sampledAt = '2026-11-30T12:00:00.000Z';

    const first = await samples.record({
      ...BenchKeys.of(benchIds.studioMac),
      sample: BenchFixtures.sample(sampledAt, { cpuPercent: 10 }),
    });
    const repeat = await samples.record({
      ...BenchKeys.of(benchIds.studioMac),
      sample: BenchFixtures.sample(sampledAt, { cpuPercent: 99 }),
    });

    expect([first, repeat]).toEqual(['created', 'duplicate']);
    expect(
      await samples.listBetween({
        workspaceId: foundingWorkspaceId,
        benchId: 'studio-mac',
        ...wholeYear,
      }),
    ).toEqual([BenchFixtures.sample(sampledAt, { cpuPercent: 10 })]);
  });

  it('lets two benches each store a sample taken at the same time', async () => {
    const { samples } = BenchRecordsDatabase.required(store);
    const sampledAt = '2026-11-30T12:00:00.000Z';

    await samples.record({
      ...BenchKeys.of(benchIds.studioMac),
      sample: BenchFixtures.sample(sampledAt),
    });
    const other = await samples.record({
      ...BenchKeys.of(benchIds.otherMac),
      sample: BenchFixtures.sample(sampledAt),
    });

    expect(other).toBe('created');
  });
});

withDatabase('DrizzleBenchMetricSampleRepository reading', () => {
  it('answers when the newest sample of a bench was taken, and null when it has none', async () => {
    const { samples } = BenchRecordsDatabase.required(store);
    for (const sampledAt of [
      '2026-11-30T12:02:00.000Z',
      '2026-11-30T12:04:00.000Z',
      '2026-11-30T12:00:00.000Z',
    ]) {
      await samples.record({
        ...BenchKeys.of(benchIds.studioMac),
        sample: BenchFixtures.sample(sampledAt),
      });
    }

    expect(
      await samples.latestSampledAt(BenchKeys.of(benchIds.studioMac)),
    ).toEqual(new Date('2026-11-30T12:04:00.000Z'));
    expect(
      await samples.latestSampledAt(BenchKeys.of(benchIds.otherMac)),
    ).toBeNull();
  });

  it('lists one bench’s samples within the range, oldest first', async () => {
    const { samples } = BenchRecordsDatabase.required(store);
    for (const sampledAt of [
      '2026-11-30T12:02:00.000Z',
      '2026-11-30T12:00:00.000Z',
      '2026-11-30T12:04:00.000Z',
    ]) {
      await samples.record({
        ...BenchKeys.of(benchIds.studioMac),
        sample: BenchFixtures.sample(sampledAt),
      });
    }
    await samples.record({
      ...BenchKeys.of(benchIds.otherMac),
      sample: BenchFixtures.sample('2026-11-30T12:01:00.000Z'),
    });

    const listed = await samples.listBetween({
      workspaceId: foundingWorkspaceId,
      benchId: 'studio-mac',
      from: new Date('2026-11-30T12:00:00.000Z'),
      until: new Date('2026-11-30T12:02:00.000Z'),
    });

    expect(listed.map((sample) => sample.sampledAt)).toEqual([
      '2026-11-30T12:00:00.000Z',
      '2026-11-30T12:02:00.000Z',
    ]);
  });
});

withDatabase('DrizzleBenchMetricSampleRepository across workspaces', () => {
  it('lists only the samples of the workspace’s own bench when two share a bench id', async () => {
    const records = BenchRecordsDatabase.required(store);
    await records.pairNeighbourStudioMac();
    const sampledAt = '2026-11-30T12:00:00.000Z';
    for (const [principalId, cpuPercent] of [
      [benchIds.studioMac, 10],
      [benchIds.neighbourStudioMac, 90],
    ] as const) {
      await records.samples.record({
        ...BenchKeys.of(principalId),
        sample: BenchFixtures.sample(sampledAt, { cpuPercent }),
      });
    }

    const [founding, neighbour] = await Promise.all(
      [foundingWorkspaceId, otherWorkspaceId].map((workspaceId) =>
        records.samples.listBetween({
          workspaceId,
          benchId: 'studio-mac',
          ...wholeYear,
        }),
      ),
    );

    expect(founding).toMatchObject([{ cpuPercent: 10 }]);
    expect(neighbour).toMatchObject([{ cpuPercent: 90 }]);
  });
});

withDatabase('DrizzleBenchMetricSampleRepository workspace column', () => {
  it('gives each sample its bench’s workspace', async () => {
    const records = BenchRecordsDatabase.required(store);
    await records.pairNeighbourStudioMac();

    for (const principalId of [
      benchIds.studioMac,
      benchIds.neighbourStudioMac,
    ]) {
      await records.samples.record({
        ...BenchKeys.of(principalId),
        sample: BenchFixtures.sample('2026-11-30T12:00:00.000Z'),
      });
    }

    await expect(
      records.database.system
        .select({
          bench: benchMetricSampleTable.serviceProfileId,
          workspaceId: benchMetricSampleTable.workspaceId,
        })
        .from(benchMetricSampleTable)
        .orderBy(asc(benchMetricSampleTable.serviceProfileId)),
    ).resolves.toEqual([
      { bench: benchIds.studioMac, workspaceId: foundingWorkspaceId },
      { bench: benchIds.neighbourStudioMac, workspaceId: otherWorkspaceId },
    ]);
  });

  it('refuses a sample in another workspace than its bench’s', async () => {
    const records = BenchRecordsDatabase.required(store);
    await records.pairNeighbourStudioMac();

    await expect(
      records.database.system.insert(benchMetricSampleTable).values({
        ...BenchMetricSampleRows.row({
          principalId: benchIds.studioMac,
          sample: BenchFixtures.sample('2026-11-30T12:00:00.000Z'),
        }),
        workspaceId: otherWorkspaceId,
      }),
    ).rejects.toMatchObject({
      cause: { constraint: 'bench_metric_sample_service_profile_workspace_fk' },
    });
  });
});
