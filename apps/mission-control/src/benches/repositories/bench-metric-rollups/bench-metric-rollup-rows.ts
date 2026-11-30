import type { InferSelectModel } from 'drizzle-orm';

import type { BenchMetricRollup } from '#src/benches/contracts/bench-metrics.ts';
import type { benchMetricRollupTable } from '#src/benches/repositories/bench-metric-rollups/bench-metric-rollups-table.ts';

type BenchMetricRollupRow = InferSelectModel<typeof benchMetricRollupTable>;

/** Rollups as `bench_metric_rollup` rows, read back. */
export class BenchMetricRollupRows {
  static rollup(row: BenchMetricRollupRow): BenchMetricRollup {
    return {
      bucketStart: row.bucketStart.toISOString(),
      sampleCount: row.sampleCount,
      cpuPercent: {
        average: row.cpuPercentAverage,
        maximum: row.cpuPercentMaximum,
      },
      memoryUsedBytes: {
        average: row.memoryUsedAverage,
        maximum: row.memoryUsedMaximum,
      },
      diskUsedBytes: {
        average: row.diskUsedAverage,
        maximum: row.diskUsedMaximum,
      },
      networkBytesIn: {
        average: row.networkInAverage,
        maximum: row.networkInMaximum,
      },
      networkBytesOut: {
        average: row.networkOutAverage,
        maximum: row.networkOutMaximum,
      },
    };
  }
}
