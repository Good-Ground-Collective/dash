import { z } from 'zod';
import type {
  BenchMetricRollup,
  BenchMetricSample,
  BenchMetricSeries,
} from '#lib/api/benches/bench-state-contracts.ts';
import { BenchFormat } from '#lib/benches/bench-format.ts';

export interface ChartPoint {
  /** Milliseconds since the epoch. */
  at: number;
  value: number;
}

export interface ChartLine {
  label: string;
  tone: 'primary' | 'secondary';
  points: ChartPoint[];
}

/** One chart on a bench's page. */
export interface BenchChart {
  id: 'cpu' | 'memory' | 'disk' | 'network';
  title: string;
  unit: 'percent' | 'bytes';
  lines: ChartLine[];
  /** The top of the scale, such as all of the memory there is. `null` scales to the highest value shown. */
  ceiling: number | null;
}

const chartsPropsSchema = z.object({
  series: z.custom<BenchMetricSeries>(),
  memoryTotalBytes: z
    .number()
    .nullable()
    .describe('Memory the bench has, for the top of the memory chart.'),
  diskTotalBytes: z
    .number()
    .nullable()
    .describe('Disk the bench has, for the top of the disk chart.'),
});

interface LineSource {
  label: string;
  tone: ChartLine['tone'];
  rollup: (rollup: BenchMetricRollup) => number;
  sample: (sample: BenchMetricSample) => number;
}

/** A bench's measurements over a range as the four charts. Rollups are plotted by their average, and come before the samples. */
export class BenchCharts {
  private readonly series: BenchMetricSeries;
  private readonly memoryTotalBytes: number | null;
  private readonly diskTotalBytes: number | null;

  constructor(props: z.input<typeof chartsPropsSchema>) {
    const valid = chartsPropsSchema.parse(props);
    this.series = valid.series;
    this.memoryTotalBytes = valid.memoryTotalBytes;
    this.diskTotalBytes = valid.diskTotalBytes;
  }

  get charts(): BenchChart[] {
    return [this.cpu(), this.memory(), this.disk(), this.network()];
  }

  private cpu(): BenchChart {
    return {
      id: 'cpu',
      title: 'CPU',
      unit: 'percent',
      ceiling: 100,
      lines: [
        this.line({
          label: 'CPU use',
          tone: 'primary',
          rollup: (rollup) => rollup.cpuPercent.average,
          sample: (sample) => sample.cpuPercent,
        }),
      ],
    };
  }

  private memory(): BenchChart {
    return {
      id: 'memory',
      title: 'Memory',
      unit: 'bytes',
      ceiling: this.memoryTotalBytes,
      lines: [
        this.line({
          label: 'Memory in use',
          tone: 'primary',
          rollup: (rollup) => rollup.memoryUsedBytes.average,
          sample: (sample) => sample.memory.usedBytes,
        }),
      ],
    };
  }

  private disk(): BenchChart {
    return {
      id: 'disk',
      title: 'Disk',
      unit: 'bytes',
      ceiling: this.diskTotalBytes,
      lines: [
        this.line({
          label: 'Disk in use',
          tone: 'primary',
          rollup: (rollup) => rollup.diskUsedBytes.average,
          sample: (sample) =>
            sample.disks.reduce((sum, disk) => sum + disk.usedBytes, 0),
        }),
      ],
    };
  }

  private network(): BenchChart {
    return {
      id: 'network',
      title: 'Network, per sample',
      unit: 'bytes',
      ceiling: null,
      lines: [
        this.line({
          label: 'Received',
          tone: 'primary',
          rollup: (rollup) => rollup.networkBytesIn.average,
          sample: (sample) => sample.network.bytesIn,
        }),
        this.line({
          label: 'Sent',
          tone: 'secondary',
          rollup: (rollup) => rollup.networkBytesOut.average,
          sample: (sample) => sample.network.bytesOut,
        }),
      ],
    };
  }

  private line(source: LineSource): ChartLine {
    const { samples, rollups } = this.series;
    const points = [
      ...rollups.map((rollup) => ({
        at: Date.parse(rollup.bucketStart),
        value: source.rollup(rollup),
      })),
      ...samples.map((sample) => ({
        at: Date.parse(sample.sampledAt),
        value: source.sample(sample),
      })),
    ].toSorted((left, right) => left.at - right.at);

    return {
      label: source.label,
      tone: source.tone,
      points: this.thinned(points),
    };
  }

  /** A range of 90 days holds tens of thousands of rollups, more than a chart has pixels for, so they are averaged into at most `MAX_POINTS` columns across the range. */
  private thinned(points: ChartPoint[]): ChartPoint[] {
    if (points.length <= BenchCharts.MAX_POINTS) return points;

    const from = Date.parse(this.series.from);
    const column = (Date.parse(this.series.to) - from) / BenchCharts.MAX_POINTS;
    const columns = Map.groupBy(points, (point) =>
      Math.floor((point.at - from) / column),
    );
    return [...columns.values()].map((members) => ({
      at: members.reduce((sum, { at }) => sum + at, 0) / members.length,
      value:
        members.reduce((sum, { value }) => sum + value, 0) / members.length,
    }));
  }

  static readonly MAX_POINTS = 360;

  /** The words for a value on a chart's scale. */
  static valueLabel(props: {
    unit: BenchChart['unit'];
    value: number;
  }): string {
    return props.unit === 'percent'
      ? BenchFormat.percent(props.value)
      : BenchFormat.bytes(props.value);
  }
}
