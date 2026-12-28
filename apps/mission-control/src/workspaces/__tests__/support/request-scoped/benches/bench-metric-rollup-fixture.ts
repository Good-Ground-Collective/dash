import { benchMetricRollupTable } from '#src/benches/repositories/bench-metric-rollups/bench-metric-rollups-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const benchMetricRollupFixture: RequestScopedFixture = {
  ownedBy: 'bench',
  column: 'service_profile_id',
  seed: (executor, rows) =>
    executor.insert(benchMetricRollupTable).values({
      serviceProfileId: rows.bench,
      bucketStart: new Date(),
      sampleCount: 1,
      cpuPercentAverage: 1,
      cpuPercentMaximum: 1,
      memoryUsedAverage: 1,
      memoryUsedMaximum: 1,
      diskUsedAverage: 1,
      diskUsedMaximum: 1,
      networkInAverage: 1,
      networkInMaximum: 1,
      networkOutAverage: 1,
      networkOutMaximum: 1,
    }),
};
