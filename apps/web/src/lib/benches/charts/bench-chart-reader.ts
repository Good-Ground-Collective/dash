import { z } from 'zod';
import type { BenchMetricSeries } from '#lib/api/benches/bench-state-contracts.ts';
import type { BenchReads } from '#lib/api/benches/http-benches.ts';
import {
  type BenchChartRangeId,
  BenchChartRanges,
} from '#lib/benches/charts/bench-chart-ranges.ts';

const rollupWindowMs = 5 * 60 * 1000;

export type BenchChartReading =
  | {
      status: 'loaded';
      series: BenchMetricSeries;
      from: number;
      to: number;
    }
  | { status: 'loading' }
  | { status: 'failed' };

export const benchChartReaderPropsSchema = z.object({
  benchId: z.string(),
  reads: z.custom<Pick<BenchReads, 'metrics'>>(
    (value) => value instanceof Object && 'metrics' in value,
  ),
  onChange: z
    .custom<(reading: BenchChartReading) => void>(
      (value) => value instanceof Function,
    )
    .describe('Told each time what the section should show changes.'),
});

export type BenchChartReaderProps = z.input<typeof benchChartReaderPropsSchema>;

/** Reads a bench's measurements for the charts. A person picking a range, even the one already shown, always reads again. The bench reporting reads again only for ranges of raw samples; a rollup range changes at most once per 5-minute window, so it reads again at most once per window. */
export class BenchChartReader {
  private readonly benchId: string;
  private readonly reads: Pick<BenchReads, 'metrics'>;
  private readonly onChange: (reading: BenchChartReading) => void;
  private latestRequest = 0;
  private lastAttempt: number | null = null;
  private lastReadWindow: number | null = null;

  constructor(props: BenchChartReaderProps) {
    const valid = benchChartReaderPropsSchema.parse(props);
    this.benchId = valid.benchId;
    this.reads = valid.reads;
    this.onChange = valid.onChange;
  }

  /** `attempt` goes up each time a person picks a range. Calling again with the same `attempt` is the bench reporting. Answers whether it read. */
  request(props: {
    rangeId: BenchChartRangeId;
    attempt: number;
    now: Date;
  }): boolean {
    const picked = props.attempt !== this.lastAttempt;
    this.lastAttempt = props.attempt;
    const window = Math.floor(props.now.getTime() / rollupWindowMs);

    if (!picked && BenchChartReader.isRollup(props.rangeId)) {
      if (this.lastReadWindow === window) return false;
    }

    this.lastReadWindow = window;
    if (picked) this.onChange({ status: 'loading' });
    void this.read(props);
    return true;
  }

  private async read(props: {
    rangeId: BenchChartRangeId;
    now: Date;
  }): Promise<void> {
    this.latestRequest += 1;
    const request = this.latestRequest;
    const range = BenchChartRanges.window({
      id: props.rangeId,
      now: props.now,
    });

    try {
      const series = await this.reads.metrics({
        benchId: this.benchId,
        from: range.from,
        to: range.to,
      });
      if (request !== this.latestRequest) return;
      this.onChange({
        status: 'loaded',
        series,
        from: range.from.getTime(),
        to: range.to.getTime(),
      });
    } catch {
      if (request !== this.latestRequest) return;
      this.onChange({ status: 'failed' });
    }
  }

  private static isRollup(rangeId: BenchChartRangeId): boolean {
    return BenchChartRanges.isRollupRange(rangeId);
  }
}
