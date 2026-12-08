/** Measures how a function's running time grows with its input, so a linear-time claim is tested without a wall-clock limit that depends on the machine. */
export class GrowthTimer {
  static readonly RUNS = 7;

  /** The median time at four times the size divided by the median time at `size`, after a warm-up. A linear function gives about 4 and a quadratic one about 16. */
  static ratio(run: (size: number) => void, size: number): number {
    run(size);
    run(size * 4);

    const small = GrowthTimer.median(run, size);
    const large = GrowthTimer.median(run, size * 4);

    return large / Math.max(small, 0.01);
  }

  private static median(run: (size: number) => void, size: number): number {
    const times = Array.from({ length: GrowthTimer.RUNS }, () => {
      const started = performance.now();

      run(size);

      return performance.now() - started;
    }).sort((left, right) => left - right);

    return times[Math.floor(times.length / 2)] ?? 0;
  }
}
