import { otherWorkspaceId } from '#src/agents/__tests__/support/agent-records-database.ts';
import { benchIds } from '#src/benches/__tests__/support/bench-records-database.ts';
import type {
  BenchHarnessesMessage,
  BenchInfoMessage,
  BenchMetricsMessage,
  BenchProcessesMessage,
} from '#src/benches/contracts/bench-report.ts';
import type {
  BenchMetricRollup,
  BenchMetricSample,
} from '#src/benches/contracts/bench-metrics.ts';
import type { NewServiceAccount } from '#src/auth/contracts/service-account.ts';

export const studioMac: NewServiceAccount = {
  kind: 'bench',
  name: 'Studio Mac',
  benchId: 'studio-mac',
  description: 'The desk machine',
  scopes: ['telemetry:write'],
};

export const otherMac: NewServiceAccount = {
  kind: 'bench',
  name: 'Other Mac',
  benchId: 'other-mac',
  description: 'Another desk',
  scopes: ['telemetry:write'],
};

export const ciReviewer: NewServiceAccount = {
  kind: 'agent',
  name: 'CI reviewer',
  agentName: 'ci-reviewer',
  description: 'Runs in GitHub Actions',
  scopes: ['telemetry:write'],
};

/** `bench.*` 1.0 messages and samples for tests. */
export class BenchFixtures {
  /** A sample taken at `sampledAt`, with `overrides` laid over it: 40% CPU, 8 GiB of 16 in use, one 100 GB disk half full, 1000 bytes in and 500 out. */
  static sample(
    sampledAt: string,
    overrides: Partial<BenchMetricSample> = {},
  ): BenchMetricSample {
    return {
      sampledAt,
      cpuPercent: 40,
      memory: { usedBytes: 8_000_000_000, totalBytes: 16_000_000_000 },
      disks: [
        { volume: '/', usedBytes: 50_000_000_000, totalBytes: 100_000_000_000 },
      ],
      network: { bytesIn: 1000, bytesOut: 500 },
      ...overrides,
    };
  }

  /** A rollup of the window starting at `bucketStart`. */
  static rollup(bucketStart: string): BenchMetricRollup {
    return {
      bucketStart,
      sampleCount: 10,
      cpuPercent: { average: 30, maximum: 60 },
      memoryUsedBytes: { average: 1, maximum: 2 },
      diskUsedBytes: { average: 1, maximum: 2 },
      networkBytesIn: { average: 1, maximum: 2 },
      networkBytesOut: { average: 1, maximum: 2 },
    };
  }

  /** A bench in a second workspace that is also called `studio-mac`, reporting dash-heartbeats 1.21.0. */
  static neighbourStudioMac() {
    return {
      principalId: benchIds.neighbourStudioMac,
      workspaceId: otherWorkspaceId,
      benchId: 'studio-mac',
      name: 'Neighbour Studio Mac',
      info: {
        ...BenchFixtures.info().payload,
        plugins: [{ id: 'dash-heartbeats@dash', version: '1.21.0' }],
      },
    };
  }

  /** The URL of studio-mac's metrics over `from` to `to`. */
  static metricsPath(from: string, to: string): string {
    return `/api/benches/studio-mac/metrics?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
  }

  static metrics(
    sampledAt: string,
    overrides: Partial<BenchMetricSample> = {},
  ): BenchMetricsMessage {
    return {
      schemaVersion: '1.0',
      kind: 'bench.metrics',
      id: crypto.randomUUID(),
      emittedAt: sampledAt,
      payload: BenchFixtures.sample(sampledAt, overrides),
    };
  }

  static info(): BenchInfoMessage {
    return {
      schemaVersion: '1.0',
      kind: 'bench.info',
      id: crypto.randomUUID(),
      emittedAt: '2026-11-30T12:00:00.000Z',
      payload: {
        hostname: 'studio-mac.local',
        os: { name: 'darwin', version: '15.1' },
        architecture: 'arm64',
        cpu: { model: 'Apple M4 Max', cores: 16 },
        memoryTotalBytes: 68_719_476_736,
        daemonVersion: '0.3.0',
      },
    };
  }

  static processes(): BenchProcessesMessage {
    return {
      schemaVersion: '1.0',
      kind: 'bench.processes',
      id: crypto.randomUUID(),
      emittedAt: '2026-11-30T12:00:00.000Z',
      payload: {
        processes: [
          {
            name: 'claude',
            running: true,
            instances: 2,
            cpuPercent: 35.5,
            memoryBytes: 900_000_000,
          },
        ],
      },
    };
  }

  static harnesses(): BenchHarnessesMessage {
    return {
      schemaVersion: '1.0',
      kind: 'bench.harnesses',
      id: crypto.randomUUID(),
      emittedAt: '2026-11-30T12:00:00.000Z',
      payload: { harnesses: [{ id: 'claude-code', version: '2.1.332' }] },
    };
  }
}
