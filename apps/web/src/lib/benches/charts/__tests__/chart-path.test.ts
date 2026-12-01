import { describe, expect, it } from 'vitest';
import type { BenchChart } from '#lib/benches/charts/bench-charts.ts';
import { ChartPath } from '#lib/benches/charts/chart-path.ts';

const minute = 60_000;

class Charts {
  static of(over: Partial<BenchChart>, points: [number, number][]) {
    return {
      id: 'cpu',
      title: 'CPU',
      unit: 'percent',
      ceiling: 100,
      lines: [
        {
          label: 'CPU use',
          tone: 'primary',
          points: points.map(([at, value]) => ({ at, value })),
        },
      ],
      ...over,
    } satisfies BenchChart;
  }
}

const layout = { from: 0, to: 100 * minute, width: 100, height: 50 };

describe('ChartPath', () => {
  it('draws time across and the value up, with 100 at the top of a percent chart', () => {
    const { lines } = new ChartPath({
      chart: Charts.of({}, [
        [0, 0],
        [50 * minute, 50],
        [100 * minute, 100],
      ]),
      ...layout,
    }).drawn;

    expect(lines[0]?.path).toBe('M0.0 50.0 L50.0 25.0 L100.0 0.0');
    expect(lines[0]?.latest).toBe(100);
  });

  it('breaks the line across a silence rather than joining it', () => {
    const { lines } = new ChartPath({
      chart: Charts.of({}, [
        [0, 10],
        [minute, 10],
        [2 * minute, 10],
        [3 * minute, 10],
        [90 * minute, 10],
      ]),
      ...layout,
    }).drawn;

    expect(lines[0]?.path.match(/M/gu)).toHaveLength(2);
  });

  it('scales a chart with no ceiling to a little above its highest value', () => {
    const { top } = new ChartPath({
      chart: Charts.of({ ceiling: null, unit: 'bytes' }, [[0, 1000]]),
      ...layout,
    }).drawn;

    expect(top).toBeCloseTo(1100);
  });

  it('draws an empty path and no latest value for a line with no points', () => {
    const { lines } = new ChartPath({ chart: Charts.of({}, []), ...layout })
      .drawn;

    expect(lines[0]).toMatchObject({ path: '', latest: null });
  });
});
