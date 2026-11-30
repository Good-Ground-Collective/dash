import { benchRollupIntervalMinutes } from '#src/benches/definitions/bench-retention/bench-retention.ts';

const intervalMilliseconds = benchRollupIntervalMinutes * 60 * 1000;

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
}
