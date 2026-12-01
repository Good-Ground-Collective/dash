import { describe, expect, it } from 'vitest';
import type { BenchMetricSeries } from '#lib/api/benches/bench-state-contracts.ts';
import {
  BenchChartReader,
  type BenchChartReading,
} from '#lib/benches/charts/bench-chart-reader.ts';

class Reads {
  calls = 0;
  failing: boolean[] = [];

  metrics = async (props: { benchId: string }): Promise<BenchMetricSeries> => {
    this.calls += 1;
    if (this.failing.shift() === true) throw new Error('down');
    return {
      benchId: props.benchId,
      from: '2026-11-30T11:00:00.000Z',
      to: '2026-11-30T12:00:00.000Z',
      samples: [],
      rollups: [],
    };
  };
}

class Section {
  readonly reads = new Reads();
  readings: BenchChartReading[] = [];
  readonly reader = new BenchChartReader({
    benchId: 'mac',
    reads: this.reads,
    onChange: (reading) => this.readings.push(reading),
  });

  get shown(): BenchChartReading | undefined {
    return this.readings.at(-1);
  }

  static later(seconds: number): Date {
    return new Date(noon.getTime() + seconds * 1000);
  }

  static async settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

const noon = new Date('2026-11-30T12:00:00.000Z');

describe('BenchChartReader picking a range', () => {
  it('reads again when the range already shown is picked after a failure', async () => {
    const section = new Section();
    section.reads.failing = [true];
    section.reader.request({ rangeId: '24h', attempt: 0, now: noon });
    await Section.settle();
    expect(section.shown?.status).toBe('failed');

    section.reader.request({
      rangeId: '24h',
      attempt: 1,
      now: Section.later(5),
    });
    expect(section.shown?.status).toBe('loading');
    await Section.settle();

    expect(section.reads.calls).toBe(2);
    expect(section.shown?.status).toBe('loaded');
  });

  it('shows the failed notice again when the second read fails too', async () => {
    const section = new Section();
    section.reads.failing = [true, true];
    section.reader.request({ rangeId: '24h', attempt: 0, now: noon });
    await Section.settle();

    section.reader.request({
      rangeId: '24h',
      attempt: 1,
      now: Section.later(5),
    });
    await Section.settle();

    expect(section.reads.calls).toBe(2);
    expect(section.shown?.status).toBe('failed');
  });
});

describe('BenchChartReader the bench reporting', () => {
  it('reads again for every report on a range of 48 hours or less', async () => {
    const section = new Section();
    section.reader.request({ rangeId: '48h', attempt: 0, now: noon });

    for (let report = 1; report <= 4; report += 1) {
      section.reader.request({
        rangeId: '48h',
        attempt: 0,
        now: Section.later(report),
      });
    }
    await Section.settle();

    expect(section.reads.calls).toBe(5);
  });

  it('reads a rollup range again at most once per 5-minute window', async () => {
    const section = new Section();
    section.reader.request({ rangeId: '90d', attempt: 0, now: noon });

    for (let report = 1; report <= 4; report += 1) {
      section.reader.request({
        rangeId: '90d',
        attempt: 0,
        now: Section.later(report * 30),
      });
    }
    await Section.settle();
    expect(section.reads.calls).toBe(1);

    section.reader.request({
      rangeId: '90d',
      attempt: 0,
      now: Section.later(301),
    });
    await Section.settle();
    expect(section.reads.calls).toBe(2);
  });

  it('still reads when a range is picked inside the window', async () => {
    const section = new Section();
    section.reader.request({ rangeId: '90d', attempt: 0, now: noon });

    section.reader.request({
      rangeId: '90d',
      attempt: 1,
      now: Section.later(10),
    });
    section.reader.request({
      rangeId: '7d',
      attempt: 2,
      now: Section.later(20),
    });
    await Section.settle();

    expect(section.reads.calls).toBe(3);
  });
});
