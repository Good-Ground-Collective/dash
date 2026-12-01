import { describe, expect, it } from 'vitest';
import { BenchFreshness } from '#lib/benches/freshness/bench-freshness.ts';

const minute = 60 * 1000;

describe('BenchFreshness windows', () => {
  it.each([
    [null, 5 * minute, 10 * minute],
    [30, 5 * minute, 10 * minute],
    [120, 5 * minute, 10 * minute],
    [240, 10 * minute, 10 * minute],
    [300, 12.5 * minute, 12.5 * minute],
    [3600, 150 * minute, 150 * minute],
  ])(
    'gives an interval of %s seconds an online window of %d ms and a sample window of %d ms',
    (interval, online, sample) => {
      expect(BenchFreshness.onlineWindowMs(interval)).toBe(online);
      expect(BenchFreshness.sampleWindowMs(interval)).toBe(sample);
    },
  );
});
