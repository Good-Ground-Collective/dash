import { z } from 'zod';
import type {
  BenchMetricSample,
  BenchProcess,
} from '#lib/api/benches/bench-state-contracts.ts';
import { BenchFormat } from '#lib/benches/bench-format.ts';
import type { BenchOverview } from '#lib/benches/bench-overview.ts';
import { BenchProcessState } from '#lib/benches/bench-process-state.ts';
import { LatestBenchSample } from '#lib/benches/latest-bench-sample.ts';
import {
  BenchPresence,
  type BenchPresenceKind,
} from '#lib/benches/bench-presence.ts';

const viewPropsSchema = z.object({
  overview: z.custom<BenchOverview>(),
  now: z.date(),
});

/** A gauge: how full something is, from 0 to 100, with the words for it. */
export interface BenchGauge {
  percent: number;
  label: string;
  detail: string;
}

/** One bench as a card on the Benches page words it. */
export class BenchOverviewView {
  private readonly overview: BenchOverview;
  private readonly now: Date;

  constructor(props: z.input<typeof viewPropsSchema>) {
    const valid = viewPropsSchema.parse(props);
    this.overview = valid.overview;
    this.now = valid.now;
  }

  get presence(): BenchPresenceKind {
    return BenchPresence.of({
      lastReportedAt: this.overview.state.lastReportedAt,
      samplingIntervalSeconds: this.overview.samplingIntervalSeconds,
      now: this.now,
    });
  }

  /** “macOS 15.1”, or `null` before the bench reports what it is. */
  get operatingSystem(): string | null {
    const { info } = this.overview.state;
    return info === null ? null : BenchFormat.operatingSystem(info.os);
  }

  /** `null` while the bench has no recent sample, such as one that is offline. */
  get cpu(): BenchGauge | null {
    const { latest } = this;
    if (latest === null) return null;
    return {
      percent: latest.cpuPercent,
      label: BenchFormat.percent(latest.cpuPercent),
      detail: 'across all cores',
    };
  }

  get memory(): BenchGauge | null {
    const { latest } = this;
    if (latest === null) return null;
    return BenchOverviewView.gauge(latest.memory);
  }

  /** Space in use summed across every volume. */
  get disk(): BenchGauge | null {
    const { latest } = this;
    if (latest === null || latest.disks.length === 0) return null;
    return BenchOverviewView.gauge({
      usedBytes: latest.disks.reduce((sum, disk) => sum + disk.usedBytes, 0),
      totalBytes: latest.disks.reduce((sum, disk) => sum + disk.totalBytes, 0),
    });
  }

  /** The watched processes with at least one instance running, busiest first. */
  get running(): BenchProcess[] {
    const processes = this.overview.state.processes?.processes ?? [];
    return processes
      .filter((process) => BenchProcessState.isRunning(process))
      .toSorted(
        (left, right) =>
          right.cpuPercent - left.cpuPercent ||
          left.name.localeCompare(right.name),
      );
  }

  /** The held sample while it is recent enough to be current; one older than its window is as good as none. */
  private get latest(): BenchMetricSample | null {
    const { latest } = this.overview;
    if (latest === null) return null;
    return LatestBenchSample.isRecent({
      sample: latest,
      samplingIntervalSeconds: this.overview.samplingIntervalSeconds,
      now: this.now,
    })
      ? latest
      : null;
  }

  private static gauge(props: {
    usedBytes: number;
    totalBytes: number;
  }): BenchGauge {
    const percent = BenchFormat.share({
      used: props.usedBytes,
      total: props.totalBytes,
    });
    return {
      percent,
      label: BenchFormat.percent(percent),
      detail: `${BenchFormat.bytes(props.usedBytes)} of ${BenchFormat.bytes(props.totalBytes)}`,
    };
  }
}
