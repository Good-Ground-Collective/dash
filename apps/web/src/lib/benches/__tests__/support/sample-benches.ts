import type {
  BenchMetricSample,
  BenchMetricSeries,
  BenchState,
} from '#lib/api/benches/bench-state-contracts.ts';

const gibibyte = 1024 ** 3;

/** Benches and samples as Mission Control sends them, for tests. */
export class SampleBenches {
  static state(
    benchId: string,
    overrides: Partial<BenchState> = {},
  ): BenchState {
    return {
      benchId,
      name: benchId,
      hue: 'blue',
      info: {
        hostname: `${benchId}.local`,
        os: { name: 'darwin', version: '15.1' },
        architecture: 'arm64',
        cpu: { model: 'Apple M3', cores: 8 },
        memoryTotalBytes: 16 * gibibyte,
        daemonVersion: '0.3.0',
      },
      processes: { processes: [] },
      harnesses: { harnesses: [] },
      lastReportedAt: '2026-11-30T12:00:00.000Z',
      ...overrides,
    };
  }

  static sample(overrides: Partial<BenchMetricSample> = {}): BenchMetricSample {
    return {
      sampledAt: '2026-11-30T12:00:00.000Z',
      cpuPercent: 40,
      memory: { usedBytes: 8 * gibibyte, totalBytes: 16 * gibibyte },
      disks: [
        { volume: '/', usedBytes: 100 * gibibyte, totalBytes: 400 * gibibyte },
        {
          volume: '/data',
          usedBytes: 100 * gibibyte,
          totalBytes: 100 * gibibyte,
        },
      ],
      network: { bytesIn: 1000, bytesOut: 500 },
      ...overrides,
    };
  }

  static wire(state: BenchState): string {
    return JSON.stringify(state);
  }

  static overview(
    benchId: string,
    latest: BenchMetricSample | null = null,
    samplingIntervalSeconds: number | null = null,
  ) {
    return {
      state: SampleBenches.state(benchId),
      latest,
      samplingIntervalSeconds,
    };
  }

  static withHarnesses(
    benchId: string,
    harnesses: { id: string; version: string }[] | null,
  ): BenchState {
    return SampleBenches.state(benchId, {
      harnesses: harnesses === null ? null : { harnesses },
    });
  }

  static rollup(bucketStart: string, cpu: number) {
    return {
      bucketStart,
      sampleCount: 10,
      cpuPercent: { average: cpu, maximum: cpu + 10 },
      memoryUsedBytes: { average: 1, maximum: 2 },
      diskUsedBytes: { average: 1, maximum: 2 },
      networkBytesIn: { average: 1, maximum: 2 },
      networkBytesOut: { average: 1, maximum: 2 },
    };
  }

  static series(overrides: Partial<BenchMetricSeries>): BenchMetricSeries {
    return {
      benchId: 'mac',
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-11-30T12:00:00.000Z',
      samples: [],
      rollups: [],
      ...overrides,
    };
  }
}
