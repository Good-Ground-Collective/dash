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
      name: 'dash_test_bench_report_retention',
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

withDatabase('bench report retention on Postgres', () => {
  it('keeps samples at full detail for 48 hours and rollups for 90 days, and nothing older', async () => {
    const { samples, rollups } = BenchRecordsDatabase.required(store);
    const workflows = new BenchReportRetentionWorkflows({ samples, rollups });
    for (const sampledAt of [
      '2026-08-30T12:01:00.000Z',
      '2026-09-01T12:01:00.000Z',
      '2026-11-28T11:59:00.000Z',
      '2026-11-28T12:01:00.000Z',
    ]) {
      await samples.record({
        principalId: benchIds.studioMac,
        sample: BenchFixtures.sample(sampledAt),
      });
    }

    await workflows.run({ now: new Date('2026-11-30T12:00:00.000Z') });

    expect(
      (await samples.listBetween({ benchId: 'studio-mac', ...wholeYear })).map(
        (sample) => sample.sampledAt,
      ),
    ).toEqual(['2026-11-28T12:01:00.000Z']);
    expect(
      (
        await rollups.listStartingBetween({
          benchId: 'studio-mac',
          from: wholeYear.from,
          before: wholeYear.until,
        })
      ).map((rollup) => rollup.bucketStart),
    ).toEqual([
      '2026-09-01T12:00:00.000Z',
      '2026-11-28T11:55:00.000Z',
      '2026-11-28T12:00:00.000Z',
    ]);
  });
});

withDatabase('bench report retention on Postgres between windows', () => {
  it('prunes on a window boundary when a run lands between boundaries, rolling the pruned window up first', async () => {
    const { samples, rollups } = BenchRecordsDatabase.required(store);
    const workflows = new BenchReportRetentionWorkflows({ samples, rollups });
    for (const sampledAt of [
      '2026-11-28T12:03:00.000Z',
      '2026-11-28T12:05:00.000Z',
    ]) {
      await samples.record({
        principalId: benchIds.studioMac,
        sample: BenchFixtures.sample(sampledAt),
      });
    }

    const outcome = await workflows.run({
      now: new Date('2026-11-30T12:02:00.000Z'),
    });

    expect(outcome).toEqual({
      windowsRolledUp: 2,
      samplesDeleted: 1,
      rollupsDeleted: 0,
    });
    expect(
      (await samples.listBetween({ benchId: 'studio-mac', ...wholeYear })).map(
        (sample) => sample.sampledAt,
      ),
    ).toEqual(['2026-11-28T12:05:00.000Z']);
    expect(
      (
        await rollups.listStartingBetween({
          benchId: 'studio-mac',
          from: wholeYear.from,
          before: wholeYear.until,
        })
      ).map((rollup) => [rollup.bucketStart, rollup.sampleCount]),
    ).toEqual([
      ['2026-11-28T12:00:00.000Z', 1],
      ['2026-11-28T12:05:00.000Z', 1],
    ]);
  });
});
