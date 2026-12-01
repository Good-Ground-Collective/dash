import type { BenchMetricSample } from '#lib/api/benches/bench-state-contracts.ts';
import type { BenchReads } from '#lib/api/benches/http-benches.ts';
import { BenchFreshness } from '#lib/benches/freshness/bench-freshness.ts';

/** A bench's current CPU, memory and disk use: the newest sample it sent while samples are still current for its sampling interval. */
export class LatestBenchSample {
  /** Whether a sample is recent enough to show as the bench's current use. */
  static isRecent(props: {
    sample: BenchMetricSample;
    samplingIntervalSeconds: number | null;
    now: Date;
  }): boolean {
    return (
      props.now.getTime() - Date.parse(props.sample.sampledAt) <=
      BenchFreshness.sampleWindowMs(props.samplingIntervalSeconds)
    );
  }

  /** `null` when the bench sent none in that time or Mission Control couldn't be asked. A bench that went quiet longer ago shows no current use. */
  static async read(props: {
    reads: Pick<BenchReads, 'metrics'>;
    benchId: string;
    samplingIntervalSeconds: number | null;
    now?: Date;
  }): Promise<BenchMetricSample | null> {
    const to = props.now ?? new Date();
    const windowMs = BenchFreshness.sampleWindowMs(
      props.samplingIntervalSeconds,
    );
    try {
      const series = await props.reads.metrics({
        benchId: props.benchId,
        from: new Date(to.getTime() - windowMs),
        to,
      });
      return series.samples.at(-1) ?? null;
    } catch {
      return null;
    }
  }
}
