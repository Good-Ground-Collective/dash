import { describe, expect, it } from 'vitest';
import { SampleAgentSessions } from '#lib/agents/__tests__/support/sample-agent-sessions.ts';
import { AgentsNow } from '#lib/home/agents-now.ts';

const { session } = SampleAgentSessions;

describe('AgentsNow', () => {
  it('lists the session that reported most recently first', () => {
    const list = AgentsNow.of([
      session('old', { parent: { minutes: 30 } }),
      session('new', { parent: { minutes: 2 } }),
    ]);

    expect(list.sessions.map((each) => each.sessionId)).toEqual(['new', 'old']);
    expect(list.hidden).toBe(0);
  });

  it('caps the list and counts what it leaves out', () => {
    const many = Array.from({ length: 8 }, (_, index) =>
      session(`s${index}`, { parent: { minutes: index + 1 } }),
    );

    const list = AgentsNow.of(many);

    expect(list.sessions).toHaveLength(AgentsNow.LIMIT);
    expect(list.hidden).toBe(8 - AgentsNow.LIMIT);
  });

  it('is empty when no agent has reported', () => {
    expect(AgentsNow.of([])).toEqual({ sessions: [], hidden: 0 });
  });
});

describe('AgentsNow ended sessions', () => {
  it('returns only the live sessions from a mix', () => {
    const list = AgentsNow.of([
      session('working', { parent: { minutes: 3 } }),
      session('done', { parent: { status: 'complete', minutes: 1 } }),
      session('failed', { parent: { status: 'failed', minutes: 2 } }),
      session('errored', { parent: { status: 'error', minutes: 4 } }),
      session('waiting', { parent: { status: 'waiting', minutes: 5 } }),
    ]);

    expect(list.sessions.map((each) => each.sessionId)).toEqual([
      'working',
      'waiting',
    ]);
  });

  it('is empty with nothing hidden when every session has ended', () => {
    const list = AgentsNow.of([
      session('done', { parent: { status: 'complete' } }),
      session('failed', { parent: { status: 'failed' } }),
      session('errored', { parent: { status: 'error' } }),
    ]);

    expect(list).toEqual({ sessions: [], hidden: 0 });
  });

  it('keeps a lost or stale session', () => {
    const list = AgentsNow.of([
      session('lost', { parent: { liveness: 'lost' } }),
      session('stale', { parent: { liveness: 'stale', minutes: 5 } }),
    ]);

    expect(list.sessions.map((each) => each.sessionId)).toEqual([
      'lost',
      'stale',
    ]);
  });

  it('applies the limit and the hidden count after filtering', () => {
    const list = AgentsNow.of(
      [
        session('done', { parent: { status: 'complete', minutes: 1 } }),
        session('a', { parent: { minutes: 2 } }),
        session('b', { parent: { minutes: 3 } }),
        session('c', { parent: { minutes: 4 } }),
      ],
      2,
    );

    expect(list.sessions.map((each) => each.sessionId)).toEqual(['a', 'b']);
    expect(list.hidden).toBe(1);
  });
});

describe('AgentsNow detail', () => {
  const now = SampleAgentSessions.at(0);

  it('names where the session works and when it started', () => {
    const detail = AgentsNow.detail({
      session: session('a', {
        parent: {
          minutes: 2,
          workspace: { repository: 'dash', branch: 'main' },
        },
      }),
      now,
    });

    expect(detail).toBe('dash · main · started 32 minutes ago');
  });

  it('leaves out the place when none was reported and uses the earliest start', () => {
    const detail = AgentsNow.detail({
      session: session('b', {
        parent: null,
        subagents: [
          SampleAgentSessions.subagent('late', { minutes: 5 }),
          SampleAgentSessions.subagent('early', { minutes: 100 }),
        ],
      }),
      now,
    });

    expect(detail).toBe('started 2 hours ago');
  });
});
