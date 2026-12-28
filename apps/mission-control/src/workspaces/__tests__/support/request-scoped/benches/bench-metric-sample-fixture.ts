import { benchMetricSampleTable } from '#src/benches/repositories/bench-metric-samples/bench-metric-samples-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const benchMetricSampleFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(benchMetricSampleTable).values({
      workspaceId: rows.workspace,
      serviceProfileId: rows.bench,
      sampledAt: new Date(),
      cpuPercent: 1,
      memoryUsedBytes: 1,
      memoryTotalBytes: 2,
      disks: [],
      diskUsedBytes: 0,
      networkBytesIn: 0,
      networkBytesOut: 0,
    }),
};
