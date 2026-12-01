/** How long a bench's report or sample stays current. A bench that samples slowly is quiet for longer between reports, so each window stretches with the bench's own sampling interval and never drops below its floor. */
export class BenchFreshness {
  /** A bench samples every 30 seconds by default, so a few missed reports means it is down. */
  static readonly ONLINE_FLOOR_MS = 5 * 60 * 1000;
  static readonly SAMPLE_FLOOR_MS = 10 * 60 * 1000;
  /** Two missed samples plus half an interval of slack for the report to arrive. */
  static readonly INTERVAL_MULTIPLE = 2.5;

  /** How long after its last report a bench still reads Online. `null` is a bench whose interval isn't known, which gets the floor. */
  static onlineWindowMs(samplingIntervalSeconds: number | null): number {
    return BenchFreshness.window({
      floorMs: BenchFreshness.ONLINE_FLOOR_MS,
      samplingIntervalSeconds,
    });
  }

  /** How long a sample stays the bench's current use. */
  static sampleWindowMs(samplingIntervalSeconds: number | null): number {
    return BenchFreshness.window({
      floorMs: BenchFreshness.SAMPLE_FLOOR_MS,
      samplingIntervalSeconds,
    });
  }

  private static window(props: {
    floorMs: number;
    samplingIntervalSeconds: number | null;
  }): number {
    if (props.samplingIntervalSeconds === null) return props.floorMs;
    return Math.max(
      props.floorMs,
      BenchFreshness.INTERVAL_MULTIPLE * props.samplingIntervalSeconds * 1000,
    );
  }
}
