import type { BenchMetricSample } from '#lib/api/benches/bench-state-contracts.ts';
import type { BenchReads } from '#lib/api/benches/http-benches.ts';

const lookbackMs = 10 * 60 * 1000;

/** A bench's current CPU, memory and disk use: the newest sample it sent in the last ten minutes. */
export class LatestBenchSample {
  /** Whether a sample is recent enough to show as the bench's current use. */
  static isRecent(props: { sample: BenchMetricSample; now: Date }): boolean {
    return (
      props.now.getTime() - Date.parse(props.sample.sampledAt) <= lookbackMs
    );
  }

  /** `null` when the bench sent none in that time or Mission Control couldn't be asked. A bench that went quiet longer ago shows no current use. */
  static async read(props: {
    reads: Pick<BenchReads, 'metrics'>;
    benchId: string;
    now?: Date;
  }): Promise<BenchMetricSample | null> {
    const to = props.now ?? new Date();
    try {
      const series = await props.reads.metrics({
        benchId: props.benchId,
        from: new Date(to.getTime() - lookbackMs),
        to,
      });
      return series.samples.at(-1) ?? null;
    } catch {
      return null;
    }
  }
}
