import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BenchFixtures } from '#src/benches/__tests__/support/bench-fixtures.ts';
import { InMemoryBenchRecords } from '#src/benches/__tests__/support/in-memory-bench-records.ts';
import { RollupBoundaryBenchMetricHistory } from '#src/benches/services/bench-metric-history/bench-metric-history.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const principalId = '00000000-0000-4000-8000-0000000000b1';

let records: InMemoryBenchRecords;
let history: RollupBoundaryBenchMetricHistory;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-30T12:02:00.000Z'));
  records = new InMemoryBenchRecords();
  records.addBench({
    principalId,
    workspaceId: foundingWorkspaceId,
    benchId: 'studio-mac',
    name: 'Studio Mac',
  });
  history = new RollupBoundaryBenchMetricHistory({
    states: records,
    samples: records,
    rollups: records,
  });
  for (const sampledAt of [
    '2026-11-28T12:03:00.000Z',
    '2026-11-28T12:05:00.000Z',
  ]) {
    await records.record({
      principalId,
      sample: BenchFixtures.sample(sampledAt),
    });
  }
  for (const bucketStart of [
    '2026-11-28T12:00:00.000Z',
    '2026-11-28T12:05:00.000Z',
  ]) {
    records.rollups.push({
      principalId,
      rollup: BenchFixtures.rollup(bucketStart),
    });
  }
});

afterEach(() => {
  vi.useRealTimers();
});

class HistoryAnswers {
  /** The sample times and rollup starts the history serves for studio-mac from `from` to `to`. */
  static async between(from: string, to: string) {
    const series = await history.between({
      workspaceId: foundingWorkspaceId,
      benchId: 'studio-mac',
      from: new Date(from),
      to: new Date(to),
    });
    return {
      samples: series.samples.map((sample) => sample.sampledAt),
      rollups: series.rollups.map((rollup) => rollup.bucketStart),
    };
  }
}

describe('RollupBoundaryBenchMetricHistory boundary', () => {
  it('serves samples from the first window boundary after 48 hours ago and rollups before it, with the clock between boundaries', async () => {
    expect(
      await HistoryAnswers.between(
        '2026-11-28T00:00:00.000Z',
        '2026-11-30T12:02:00.000Z',
      ),
    ).toEqual({
      samples: ['2026-11-28T12:05:00.000Z'],
      rollups: ['2026-11-28T12:00:00.000Z'],
    });
  });

  it('serves only rollups for a range that ends before the boundary', async () => {
    expect(
      await HistoryAnswers.between(
        '2026-11-28T00:00:00.000Z',
        '2026-11-28T12:04:00.000Z',
      ),
    ).toEqual({ samples: [], rollups: ['2026-11-28T12:00:00.000Z'] });
  });

  it('serves only samples for a range that starts after the boundary', async () => {
    expect(
      await HistoryAnswers.between(
        '2026-11-28T12:05:00.000Z',
        '2026-11-30T12:02:00.000Z',
      ),
    ).toEqual({ samples: ['2026-11-28T12:05:00.000Z'], rollups: [] });
  });
});
