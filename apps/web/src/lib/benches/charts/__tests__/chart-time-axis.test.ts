import { describe, expect, it } from 'vitest';
import { ChartTimeAxis } from '#lib/benches/charts/chart-time-axis.ts';

const hour = 60 * 60 * 1000;
const noon = new Date(2026, 10, 30, 12, 0).getTime();

describe('ChartTimeAxis', () => {
  it('labels a range of a day or two by the time of day at its start, middle and end', () => {
    const axis = new ChartTimeAxis({ from: noon - 24 * hour, to: noon });

    expect(axis.labels).toEqual(['12:00', '00:00', '12:00']);
  });

  it('labels a longer range by date', () => {
    const axis = new ChartTimeAxis({ from: noon - 30 * 24 * hour, to: noon });

    expect(axis.labels).toEqual(['31 Oct', '15 Nov', '30 Nov']);
  });
});
