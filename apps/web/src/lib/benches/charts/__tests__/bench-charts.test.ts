import { describe, expect, it } from 'vitest';
import { SampleBenches } from '#lib/benches/__tests__/support/sample-benches.ts';
import { BenchCharts } from '#lib/benches/charts/bench-charts.ts';

const { rollup, series } = SampleBenches;

describe('BenchCharts lines', () => {
  it('has a chart each for CPU, memory, disk and network, with two lines for network', () => {
    const { charts } = new BenchCharts({
      series: series({ samples: [SampleBenches.sample()] }),
      memoryTotalBytes: 16,
      diskTotalBytes: 500,
    });

    expect(charts.map((chart) => [chart.id, chart.lines.length])).toEqual([
      ['cpu', 1],
      ['memory', 1],
      ['disk', 1],
      ['network', 2],
    ]);
    expect(charts.map((chart) => chart.ceiling)).toEqual([100, 16, 500, null]);
  });

  it('plots rollups by their average before the samples, in time order', () => {
    const [cpu] = new BenchCharts({
      series: series({
        rollups: [rollup('2026-11-10T00:00:00.000Z', 20)],
        samples: [SampleBenches.sample({ cpuPercent: 70 })],
      }),
      memoryTotalBytes: null,
      diskTotalBytes: null,
    }).charts;

    expect(cpu?.lines[0]?.points.map((point) => point.value)).toEqual([20, 70]);
  });

  it('adds every volume together for the disk line', () => {
    const disk = new BenchCharts({
      series: series({ samples: [SampleBenches.sample()] }),
      memoryTotalBytes: null,
      diskTotalBytes: null,
    }).charts.find((chart) => chart.id === 'disk');

    expect(disk?.lines[0]?.points[0]?.value).toBe(200 * 1024 ** 3);
  });
});

describe('BenchCharts scale', () => {
  it('averages a long range into no more columns than a chart can show', () => {
    const rollups = Array.from({ length: 2000 }, (_, index) =>
      rollup(
        new Date(
          Date.parse('2026-11-01T00:00:00.000Z') + index * 300_000,
        ).toISOString(),
        50,
      ),
    );

    const [cpu] = new BenchCharts({
      series: series({ rollups }),
      memoryTotalBytes: null,
      diskTotalBytes: null,
    }).charts;

    expect(cpu?.lines[0]?.points.length).toBeLessThanOrEqual(
      BenchCharts.MAX_POINTS,
    );
    expect(cpu?.lines[0]?.points.every((point) => point.value === 50)).toBe(
      true,
    );
  });

  it('words a value on its own scale', () => {
    expect(BenchCharts.valueLabel({ unit: 'percent', value: 41.6 })).toBe(
      '42%',
    );
    expect(BenchCharts.valueLabel({ unit: 'bytes', value: 2048 })).toBe(
      '2.0 KB',
    );
  });
});
