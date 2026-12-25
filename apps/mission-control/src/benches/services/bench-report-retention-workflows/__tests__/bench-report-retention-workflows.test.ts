import { beforeEach, describe, expect, it } from 'vitest';

import { BenchFixtures } from '#src/benches/__tests__/support/bench-fixtures.ts';
import { InMemoryBenchRecords } from '#src/benches/__tests__/support/in-memory-bench-records.ts';
import { BenchReportRetentionNotRegisteredError } from '#src/benches/errors.ts';
import { BenchReportRetentionWorkflows } from '#src/benches/services/bench-report-retention-workflows/bench-report-retention-workflows.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const principalId = '00000000-0000-4000-8000-0000000000b1';

let records: InMemoryBenchRecords;
let workflows: BenchReportRetentionWorkflows;

beforeEach(() => {
  records = new InMemoryBenchRecords();
  records.addBench({
    principalId,
    workspaceId: foundingWorkspaceId,
    benchId: 'studio-mac',
    name: 'Studio Mac',
  });
  workflows = new BenchReportRetentionWorkflows({
    samples: records,
    rollups: records,
  });
});

describe('BenchReportRetentionWorkflows rollups', () => {
  it('rolls up a finished window and leaves the window still open', async () => {
    await records.record({
      principalId,
      sample: BenchFixtures.sample('2026-11-30T12:01:00.000Z', {
        cpuPercent: 20,
      }),
    });
    await records.record({
      principalId,
      sample: BenchFixtures.sample('2026-11-30T12:04:30.000Z', {
        cpuPercent: 60,
      }),
    });
    await records.record({
      principalId,
      sample: BenchFixtures.sample('2026-11-30T12:05:30.000Z'),
    });

    const outcome = await workflows.run({
      now: new Date('2026-11-30T12:07:00.000Z'),
    });

    expect(outcome.windowsRolledUp).toBe(1);
    expect(records.rollups.map((stored) => stored.rollup)).toMatchObject([
      {
        bucketStart: '2026-11-30T12:00:00.000Z',
        sampleCount: 2,
        cpuPercent: { average: 40, maximum: 60 },
      },
    ]);
  });

  it('writes nothing when no new sample has finished a window', async () => {
    await records.record({
      principalId,
      sample: BenchFixtures.sample('2026-11-30T12:01:00.000Z'),
    });
    await workflows.run({ now: new Date('2026-11-30T12:07:00.000Z') });

    const again = await workflows.run({
      now: new Date('2026-11-30T12:12:00.000Z'),
    });

    expect(again.windowsRolledUp).toBe(0);
  });
});

describe('BenchReportRetentionWorkflows backfill', () => {
  it('rewrites a window already rolled up when a backfilled sample lands in it', async () => {
    await records.record({
      principalId,
      sample: BenchFixtures.sample('2026-11-30T12:01:00.000Z', {
        cpuPercent: 20,
      }),
    });
    await workflows.run({ now: new Date('2026-11-30T12:07:00.000Z') });
    await records.record({
      principalId,
      sample: BenchFixtures.sample('2026-11-30T12:03:00.000Z', {
        cpuPercent: 80,
      }),
    });

    await workflows.run({ now: new Date('2026-11-30T12:12:00.000Z') });

    expect(records.rollups.map((stored) => stored.rollup)).toMatchObject([
      {
        bucketStart: '2026-11-30T12:00:00.000Z',
        sampleCount: 2,
        cpuPercent: { average: 50, maximum: 80 },
      },
    ]);
  });
});

describe('BenchReportRetentionWorkflows pruning', () => {
  it('deletes samples after 48 hours and rollups after 90 days, keeping both at the limit', async () => {
    for (const sampledAt of [
      '2026-11-28T11:59:00.000Z',
      '2026-11-28T12:00:00.000Z',
    ]) {
      await records.record({
        principalId,
        sample: BenchFixtures.sample(sampledAt),
      });
    }
    for (const bucketStart of [
      '2026-08-31T11:55:00.000Z',
      '2026-09-01T12:00:00.000Z',
    ]) {
      records.rollups.push({
        principalId,
        rollup: BenchFixtures.rollup(bucketStart),
      });
    }

    const outcome = await workflows.prune({
      now: new Date('2026-11-30T12:00:00.000Z'),
    });

    expect(outcome).toEqual({ samplesDeleted: 1, rollupsDeleted: 1 });
    expect(records.samples.map((stored) => stored.sample.sampledAt)).toEqual([
      '2026-11-28T12:00:00.000Z',
    ]);
    expect(records.rollups.map((stored) => stored.rollup.bucketStart)).toEqual([
      '2026-09-01T12:00:00.000Z',
    ]);
  });
});

describe('BenchReportRetentionWorkflows pruning between windows', () => {
  it('prunes on a window boundary when it runs between boundaries, so no window is left partly pruned', async () => {
    for (const sampledAt of [
      '2026-11-28T12:03:00.000Z',
      '2026-11-28T12:05:00.000Z',
    ]) {
      await records.record({
        principalId,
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
    expect(records.samples.map((stored) => stored.sample.sampledAt)).toEqual([
      '2026-11-28T12:05:00.000Z',
    ]);
    expect(records.rollups.map((stored) => stored.rollup)).toMatchObject([
      { bucketStart: '2026-11-28T12:00:00.000Z', sampleCount: 1 },
      { bucketStart: '2026-11-28T12:05:00.000Z', sampleCount: 1 },
    ]);
  });
});

describe('BenchReportRetentionWorkflows activation', () => {
  it('refuses to activate before its workflow is registered', async () => {
    await expect(workflows.activate()).rejects.toThrow(
      BenchReportRetentionNotRegisteredError,
    );
  });
});
