import { describe, expect, it } from 'vitest';
import { SampleBenches } from '#lib/benches/__tests__/support/sample-benches.ts';
import { BenchOverviewView } from '#lib/benches/bench-overview-view.ts';
import { BenchProcessState } from '#lib/benches/bench-process-state.ts';

const now = new Date('2026-11-30T12:01:00.000Z');

describe('BenchOverviewView gauges', () => {
  it('words the bench’s system and how busy it is', () => {
    const view = new BenchOverviewView({
      overview: {
        state: SampleBenches.state('mac'),
        latest: SampleBenches.sample(),
        samplingIntervalSeconds: null,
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
        samplingIntervalSeconds: null,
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
        samplingIntervalSeconds: null,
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
        samplingIntervalSeconds: null,
      },
      now,
    });

    expect(view.running.map((process) => process.name)).toEqual([
      'claude',
      'herdr',
    ]);
  });
});

describe('BenchOverviewView disagreeing process payloads', () => {
  it('counts instances alone: none means not running, some means running', () => {
    const entry = (props: {
      name: string;
      running: boolean;
      instances: number;
    }) => ({ cpuPercent: 1, memoryBytes: 1, ...props });
    const view = new BenchOverviewView({
      overview: {
        state: SampleBenches.state('mac', {
          processes: {
            processes: [
              entry({ name: 'stale', running: true, instances: 0 }),
              entry({ name: 'busy', running: false, instances: 2 }),
            ],
          },
        }),
        latest: null,
        samplingIntervalSeconds: null,
      },
      now,
    });

    expect(view.running.map((process) => process.name)).toEqual(['busy']);
    expect(BenchProcessState.isRunning({ instances: 0 })).toBe(false);
    expect(BenchProcessState.label({ instances: 0 })).toBe('Not running');
    expect(BenchProcessState.isRunning({ instances: 2 })).toBe(true);
    expect(BenchProcessState.label({ instances: 2 })).toBe('Running ×2');
    expect(BenchProcessState.label({ instances: 1 })).toBe('Running');
  });
});

describe('BenchOverviewView stale samples', () => {
  const view = (minutesAgo: number) =>
    new BenchOverviewView({
      overview: {
        state: SampleBenches.state('mac'),
        latest: SampleBenches.sample({
          sampledAt: new Date(
            now.getTime() - minutesAgo * 60_000,
          ).toISOString(),
        }),
        samplingIntervalSeconds: null,
      },
      now,
    });

  it('treats a held sample older than ten minutes as absent', () => {
    const stale = view(11);

    expect(stale.cpu).toBeNull();
    expect(stale.memory).toBeNull();
    expect(stale.disk).toBeNull();
  });

  it('shows a sample five minutes old', () => {
    const fresh = view(5);

    expect(fresh.cpu).not.toBeNull();
    expect(fresh.memory).not.toBeNull();
    expect(fresh.disk).not.toBeNull();
  });
});

describe('BenchOverviewView on a slow sampling interval', () => {
  const slowBench = (minutesAgo: number) => {
    const at = new Date(now.getTime() - minutesAgo * 60_000).toISOString();
    return new BenchOverviewView({
      overview: {
        state: SampleBenches.state('mac', { lastReportedAt: at }),
        latest: SampleBenches.sample({ sampledAt: at }),
        samplingIntervalSeconds: 3600,
      },
      now,
    });
  };

  it('reads Online with its last sample shown fifty minutes after its report', () => {
    const view = slowBench(50);

    expect(view.presence).toBe('online');
    expect(view.cpu).not.toBeNull();
  });

  it('reads Offline with no sample one minute past two and a half intervals', () => {
    const view = slowBench(151);

    expect(view.presence).toBe('offline');
    expect(view.cpu).toBeNull();
  });
});
