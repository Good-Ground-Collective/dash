import { describe, expect, it } from 'vitest';
import { SampleAgentSessions } from '#lib/agents/__tests__/support/sample-agent-sessions.ts';
import { SampleBenches } from '#lib/benches/__tests__/support/sample-benches.ts';
import { BenchesNow } from '#lib/home/benches-now.ts';

const now = new Date('2026-11-30T12:01:00.000Z');
const { session } = SampleAgentSessions;

describe('BenchesNow', () => {
  it('words each bench’s status and how busy it is', () => {
    const [row] = BenchesNow.of({
      benches: [SampleBenches.overview('mac', SampleBenches.sample())],
      sessions: [],
      now,
    });

    expect(row).toEqual({
      benchId: 'mac',
      name: 'mac',
      presence: 'online',
      cpu: '40%',
      memory: '50%',
      disk: '40%',
      agents: 0,
    });
  });

  it('has no gauges for a bench with no recent sample', () => {
    const [row] = BenchesNow.of({
      benches: [SampleBenches.overview('mac')],
      sessions: [],
      now,
    });

    expect([row?.cpu, row?.memory, row?.disk]).toEqual([null, null, null]);
  });

  it('counts the sessions that have not ended on each bench', () => {
    const rows = BenchesNow.of({
      benches: [SampleBenches.overview('mac'), SampleBenches.overview('pi')],
      sessions: [
        session('a', { benchId: 'mac' }),
        session('b', { benchId: 'mac', parent: { status: 'waiting' } }),
        session('c', { benchId: 'mac', parent: { status: 'complete' } }),
        session('d', { benchId: 'pi', parent: { status: 'failed' } }),
        session('e', { benchId: null }),
        session('f', { benchId: 'gone' }),
      ],
      now,
    });

    expect(rows.map((row) => [row.benchId, row.agents])).toEqual([
      ['mac', 2],
      ['pi', 0],
    ]);
  });
});

describe('BenchesNow order and wording', () => {
  it('lists benches that are up first, then by name', () => {
    const silent = SampleBenches.state('alpha', {
      lastReportedAt: '2026-11-30T11:00:00.000Z',
    });
    const never = SampleBenches.state('beta', { lastReportedAt: null });
    const rows = BenchesNow.of({
      benches: [
        { state: never, latest: null, samplingIntervalSeconds: null },
        { state: silent, latest: null, samplingIntervalSeconds: null },
        SampleBenches.overview('zulu'),
        SampleBenches.overview('mike'),
      ],
      sessions: [],
      now,
    });

    expect(rows.map((row) => [row.benchId, row.presence])).toEqual([
      ['mike', 'online'],
      ['zulu', 'online'],
      ['alpha', 'offline'],
      ['beta', 'never'],
    ]);
  });

  it('is empty when no bench is paired', () => {
    expect(BenchesNow.of({ benches: [], sessions: [], now })).toEqual([]);
  });

  it('words the agent count', () => {
    expect([0, 1, 3].map((count) => BenchesNow.agentsLabel(count))).toEqual([
      'No agents',
      '1 agent',
      '3 agents',
    ]);
  });
});
