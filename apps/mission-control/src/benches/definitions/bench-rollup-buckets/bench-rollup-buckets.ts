import {
  benchRollupIntervalMinutes,
  benchSampleRetentionHours,
} from '#src/benches/definitions/bench-retention/bench-retention.ts';

const intervalMilliseconds = benchRollupIntervalMinutes * 60 * 1000;
const sampleRetentionMilliseconds = benchSampleRetentionHours * 60 * 60 * 1000;

/** The 5-minute windows rollups are written for. Windows start on the clock, at :00, :05, :10 and so on in UTC. */
export class BenchRollupBuckets {
  static readonly INTERVAL_SECONDS = benchRollupIntervalMinutes * 60;

  /** The start of the window `moment` falls in. */
  static startOf(moment: Date): Date {
    return new Date(
      Math.floor(moment.getTime() / intervalMilliseconds) *
        intervalMilliseconds,
    );
  }

  /** `moment` when it opens a window, otherwise the start of the next one. */
  static firstStartAtOrAfter(moment: Date): Date {
    return new Date(
      Math.ceil(moment.getTime() / intervalMilliseconds) * intervalMilliseconds,
    );
  }

  /** The oldest instant a raw sample is kept or accepted at when it is `now`: the first window start at or after `now` less the sample retention. Always a window start, so a window is pruned whole or kept whole and a rollup is never recomputed from a partly pruned window. Pruning, ingest expiry and history all cut here. */
  static rawSamplesCutoff(now: Date): Date {
    return BenchRollupBuckets.firstStartAtOrAfter(
      new Date(now.getTime() - sampleRetentionMilliseconds),
    );
  }
}
