import type { InferInsertModel, InferSelectModel } from 'drizzle-orm';

import type { BenchMetricSample } from '#src/benches/contracts/bench-metrics.ts';
import type { benchMetricSampleTable } from '#src/benches/repositories/bench-metric-samples/bench-metric-samples-table.ts';

type BenchMetricSampleRow = InferSelectModel<typeof benchMetricSampleTable>;
type NewBenchMetricSampleRow = InferInsertModel<typeof benchMetricSampleTable>;

/** Samples as `bench_metric_sample` rows, and back. */
export class BenchMetricSampleRows {
  /** The sample's row without its `workspace_id`, which the bench account gives, not the sample. */
  static row(props: {
    principalId: string;
    sample: BenchMetricSample;
  }): Omit<NewBenchMetricSampleRow, 'workspaceId'> {
    const { sample } = props;
    return {
      serviceProfileId: props.principalId,
      sampledAt: new Date(sample.sampledAt),
      cpuPercent: sample.cpuPercent,
      memoryUsedBytes: sample.memory.usedBytes,
      memoryTotalBytes: sample.memory.totalBytes,
      disks: sample.disks,
      diskUsedBytes: sample.disks.reduce(
        (total, disk) => total + disk.usedBytes,
        0,
      ),
      networkBytesIn: sample.network.bytesIn,
      networkBytesOut: sample.network.bytesOut,
    };
  }

  static sample(row: BenchMetricSampleRow): BenchMetricSample {
    return {
      sampledAt: row.sampledAt.toISOString(),
      cpuPercent: row.cpuPercent,
      memory: {
        usedBytes: row.memoryUsedBytes,
        totalBytes: row.memoryTotalBytes,
      },
      disks: row.disks,
      network: { bytesIn: row.networkBytesIn, bytesOut: row.networkBytesOut },
    };
  }
}
