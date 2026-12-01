export const minute = 60 * 1000;
export const hour = 60 * minute;
export const gibibyte = 1024 ** 3;

/** The measurements a stub bench reports: waves with their own periods, so charts have something to draw. */
export class BenchMeasurements {
  /** Every multiple of `step` from `from` to `to`. */
  static grid(props: { from: number; to: number; step: number }): number[] {
    const first = Math.ceil(props.from / props.step) * props.step;
    const times: number[] = [];
    for (let at = first; at <= props.to; at += props.step) times.push(at);
    return times;
  }

  /** One raw sample at `at`. `cpuPercent` replaces the wave's CPU use when given. */
  static sample(props: { at: number; cpuPercent: number | null }) {
    const { at } = props;
    return {
      sampledAt: new Date(at).toISOString(),
      cpuPercent:
        props.cpuPercent ??
        BenchMeasurements.wave({ at, period: 3 * hour, low: 12, high: 48 }),
      memory: {
        usedBytes: Math.round(
          BenchMeasurements.wave({
            at,
            period: 8 * hour,
            low: 22 * gibibyte,
            high: 38 * gibibyte,
          }),
        ),
        totalBytes: 64 * gibibyte,
      },
      disks: [
        {
          volume: '/',
          usedBytes: 410 * gibibyte,
          totalBytes: 1000 * gibibyte,
        },
      ],
      network: {
        bytesIn: Math.round(
          BenchMeasurements.wave({ at, period: 2 * hour, low: 1e5, high: 4e6 }),
        ),
        bytesOut: Math.round(
          BenchMeasurements.wave({ at, period: 5 * hour, low: 5e4, high: 1e6 }),
        ),
      },
    };
  }

  /** One rollup window starting at `at`. */
  static rollup(at: number) {
    const statistic = (props: {
      low: number;
      high: number;
      period: number;
    }) => {
      const average = BenchMeasurements.wave({ at, ...props });
      return { average, maximum: average * 1.2 };
    };
    return {
      bucketStart: new Date(at).toISOString(),
      sampleCount: 10,
      cpuPercent: statistic({ low: 12, high: 48, period: 3 * hour }),
      memoryUsedBytes: statistic({
        low: 22 * gibibyte,
        high: 38 * gibibyte,
        period: 8 * hour,
      }),
      diskUsedBytes: statistic({
        low: 405 * gibibyte,
        high: 410 * gibibyte,
        period: 24 * hour,
      }),
      networkBytesIn: statistic({ low: 1e5, high: 4e6, period: 2 * hour }),
      networkBytesOut: statistic({ low: 5e4, high: 1e6, period: 5 * hour }),
    };
  }

  private static wave(props: {
    at: number;
    period: number;
    low: number;
    high: number;
  }): number {
    const phase = Math.sin((props.at / props.period) * 2 * Math.PI);
    return props.low + ((phase + 1) / 2) * (props.high - props.low);
  }
}
