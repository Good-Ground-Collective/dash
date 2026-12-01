import { describe, expect, it } from 'vitest';
import { SampleBenches } from '#lib/benches/__tests__/support/sample-benches.ts';
import { BenchOverviewView } from '#lib/benches/bench-overview-view.ts';

const now = new Date('2026-11-30T12:01:00.000Z');

describe('BenchOverviewView gauges', () => {
  it('words the bench’s system and how busy it is', () => {
    const view = new BenchOverviewView({
      overview: {
        state: SampleBenches.state('mac'),
        latest: SampleBenches.sample(),
      },
      now,
    });

    expect(view.presence).toBe('online');
    expect(view.operatingSystem).toBe('macOS 15.1');
    expect(view.cpu?.label).toBe('40%');
    expect(view.memory).toMatchObject({
      percent: 50,
      detail: '8.0 GB of 16 GB',
    });
  });

  it('adds the volumes up for the disk', () => {
    const view = new BenchOverviewView({
      overview: {
        state: SampleBenches.state('mac'),
        latest: SampleBenches.sample(),
      },
      now,
    });

    expect(view.disk).toMatchObject({
      percent: 40,
      detail: '200 GB of 500 GB',
    });
  });

  it('has no gauges without a recent sample, and no system before the bench says', () => {
    const view = new BenchOverviewView({
      overview: {
        state: SampleBenches.state('new', { info: null, lastReportedAt: null }),
        latest: null,
      },
      now,
    });

    expect([view.cpu, view.memory, view.disk]).toEqual([null, null, null]);
    expect(view.operatingSystem).toBeNull();
    expect(view.presence).toBe('never');
  });
});

describe('BenchOverviewView processes', () => {
  it('lists only the processes that are running, busiest first', () => {
    const view = new BenchOverviewView({
      overview: {
        state: SampleBenches.state('mac', {
          processes: {
            processes: [
              {
                name: 'docker',
                running: false,
                instances: 0,
                cpuPercent: 0,
                memoryBytes: 0,
              },
              {
                name: 'herdr',
                running: true,
                instances: 1,
                cpuPercent: 3,
                memoryBytes: 1,
              },
              {
                name: 'claude',
                running: true,
                instances: 2,
                cpuPercent: 40,
                memoryBytes: 1,
              },
            ],
          },
        }),
        latest: null,
      },
      now,
    });

    expect(view.running.map((process) => process.name)).toEqual([
      'claude',
      'herdr',
    ]);
  });
});
