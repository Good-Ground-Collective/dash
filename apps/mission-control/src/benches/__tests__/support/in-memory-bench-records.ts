import type {
  BenchMetricRollup,
  BenchMetricSample,
} from '#src/benches/contracts/bench-metrics.ts';
import type {
  BenchState,
  BenchStateChange,
} from '#src/benches/contracts/bench-state.ts';
import { BenchRollupBuckets } from '#src/benches/definitions/bench-rollup-buckets/bench-rollup-buckets.ts';
import type { BenchMetricRollupRepository } from '#src/benches/repositories/bench-metric-rollups/bench-metric-rollup-repository.ts';
import type { BenchMetricSampleRepository } from '#src/benches/repositories/bench-metric-samples/bench-metric-sample-repository.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';

interface StoredSample {
  principalId: string;
  sample: BenchMetricSample;
  rolledUp: boolean;
}

interface StoredRollup {
  principalId: string;
  rollup: BenchMetricRollup;
}

/** Bench state, samples and rollups held in memory, with the same rules as the Postgres repositories. */
export class InMemoryBenchRecords
  implements
    BenchStateRepository,
    BenchMetricSampleRepository,
    BenchMetricRollupRepository
{
  readonly samples: StoredSample[] = [];
  readonly rollups: StoredRollup[] = [];
  private readonly states = new Map<string, BenchState>();
  private readonly principals = new Map<string, string>();

  /** Makes `principalId` the bench account `benchId`, with no state yet. */
  addBench(props: {
    principalId: string;
    benchId: string;
    name: string;
  }): void {
    this.principals.set(props.principalId, props.benchId);
    this.states.set(props.benchId, {
      benchId: props.benchId,
      name: props.name,
      hue: 'neutral',
      info: null,
      processes: null,
      harnesses: null,
      lastReportedAt: null,
    });
  }

  /** The principal that holds bench `benchId`. */
  principalOf(benchId: string): string {
    for (const [principalId, known] of this.principals) {
      if (known === benchId) {
        return principalId;
      }
    }
    throw new TypeError(`No bench called ${benchId}`);
  }

  async update(props: {
    principalId: string;
    reportedAt: Date;
    change: BenchStateChange;
  }): Promise<BenchState> {
    const benchId = this.principals.get(props.principalId) ?? '';
    const state = this.states.get(benchId);
    if (state === undefined) {
      throw new TypeError(`No bench for principal ${props.principalId}`);
    }
    const updated = {
      ...state,
      ...props.change,
      lastReportedAt: props.reportedAt.toISOString(),
    };
    this.states.set(benchId, updated);
    return updated;
  }

  async find(props: { benchId: string }): Promise<BenchState | null> {
    return this.states.get(props.benchId) ?? null;
  }

  async list(): Promise<BenchState[]> {
    return [...this.states.values()].sort((a, b) =>
      a.benchId.localeCompare(b.benchId),
    );
  }

  async record(props: {
    principalId: string;
    sample: BenchMetricSample;
  }): Promise<'created' | 'duplicate'> {
    const repeated = this.samples.some(
      (stored) =>
        stored.principalId === props.principalId &&
        stored.sample.sampledAt === props.sample.sampledAt,
    );
    if (!repeated) {
      this.samples.push({ ...props, rolledUp: false });
    }
    return repeated ? 'duplicate' : 'created';
  }

  async latestSampledAt(props: { principalId: string }): Promise<Date | null> {
    const taken = this.samples
      .filter((stored) => stored.principalId === props.principalId)
      .map((stored) => Date.parse(stored.sample.sampledAt));
    return taken.length === 0 ? null : new Date(Math.max(...taken));
  }

  async listBetween(props: {
    benchId: string;
    from: Date;
    until: Date;
  }): Promise<BenchMetricSample[]> {
    return this.samples
      .filter(
        (stored) =>
          this.principals.get(stored.principalId) === props.benchId &&
          Date.parse(stored.sample.sampledAt) >= props.from.getTime() &&
          Date.parse(stored.sample.sampledAt) <= props.until.getTime(),
      )
      .map((stored) => stored.sample)
      .sort((a, b) => a.sampledAt.localeCompare(b.sampledAt));
  }

  async deleteSampledBefore(props: { cutoff: Date }): Promise<number> {
    return InMemoryBenchRecords.removeWhere(
      this.samples,
      (stored) => Date.parse(stored.sample.sampledAt) < props.cutoff.getTime(),
    );
  }

  async rollUpFinished(props: {
    before: Date;
    rolledUpAt: Date;
  }): Promise<number> {
    const due = this.samples.filter(
      (stored) =>
        !stored.rolledUp &&
        Date.parse(stored.sample.sampledAt) < props.before.getTime(),
    );
    const windows = new Map<string, { principalId: string; start: Date }>();
    for (const stored of due) {
      const start = BenchRollupBuckets.startOf(
        new Date(stored.sample.sampledAt),
      );
      windows.set(`${stored.principalId}@${start.toISOString()}`, {
        principalId: stored.principalId,
        start,
      });
      stored.rolledUp = true;
    }

    for (const window of windows.values()) {
      this.writeRollup(window);
    }
    return windows.size;
  }

  async listStartingBetween(props: {
    benchId: string;
    from: Date;
    before: Date;
  }): Promise<BenchMetricRollup[]> {
    return this.rollups
      .filter(
        (stored) =>
          this.principals.get(stored.principalId) === props.benchId &&
          Date.parse(stored.rollup.bucketStart) >= props.from.getTime() &&
          Date.parse(stored.rollup.bucketStart) < props.before.getTime(),
      )
      .map((stored) => stored.rollup)
      .sort((a, b) => a.bucketStart.localeCompare(b.bucketStart));
  }

  async deleteStartingBefore(props: { cutoff: Date }): Promise<number> {
    return InMemoryBenchRecords.removeWhere(
      this.rollups,
      (stored) =>
        Date.parse(stored.rollup.bucketStart) < props.cutoff.getTime(),
    );
  }

  private writeRollup(window: { principalId: string; start: Date }): void {
    const end =
      window.start.getTime() + BenchRollupBuckets.INTERVAL_SECONDS * 1000;
    const inWindow = this.samples
      .filter(
        (stored) =>
          stored.principalId === window.principalId &&
          Date.parse(stored.sample.sampledAt) >= window.start.getTime() &&
          Date.parse(stored.sample.sampledAt) < end,
      )
      .map((stored) => stored.sample);
    const statistic = (read: (sample: BenchMetricSample) => number) => {
      const values = inWindow.map(read);
      return {
        average:
          values.reduce((total, value) => total + value, 0) / values.length,
        maximum: Math.max(...values),
      };
    };

    const rollup: BenchMetricRollup = {
      bucketStart: window.start.toISOString(),
      sampleCount: inWindow.length,
      cpuPercent: statistic((sample) => sample.cpuPercent),
      memoryUsedBytes: statistic((sample) => sample.memory.usedBytes),
      diskUsedBytes: statistic((sample) =>
        sample.disks.reduce((total, disk) => total + disk.usedBytes, 0),
      ),
      networkBytesIn: statistic((sample) => sample.network.bytesIn),
      networkBytesOut: statistic((sample) => sample.network.bytesOut),
    };
    InMemoryBenchRecords.removeWhere(
      this.rollups,
      (stored) =>
        stored.principalId === window.principalId &&
        stored.rollup.bucketStart === rollup.bucketStart,
    );
    this.rollups.push({ principalId: window.principalId, rollup });
  }

  private static removeWhere<Item>(
    items: Item[],
    matches: (item: Item) => boolean,
  ): number {
    const kept = items.filter((item) => !matches(item));
    const removed = items.length - kept.length;
    items.splice(0, items.length, ...kept);
    return removed;
  }
}
