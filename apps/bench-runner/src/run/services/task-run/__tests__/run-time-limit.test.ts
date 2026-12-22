import { describe, expect, it } from 'vitest';

import { RunTimeLimit } from '#src/run/services/task-run/run-time-limit.ts';

const now = Date.parse('2026-01-01T00:00:00.000Z');
const runTimeLimit = new RunTimeLimit();

describe('RunTimeLimit', () => {
  it('gives a chat no time limit, however near its deadline', () => {
    const allowed = runTimeLimit.timeAllowed({
      start: {
        kind: 'chat',
        timeLimitMs: 5000,
        deadline: '2025-12-31T00:00:00.000Z',
      },
      now,
    });

    expect(allowed).toBeNull();
  });

  it('caps research at timeLimitMs when the deadline is further off', () => {
    const allowed = runTimeLimit.timeAllowed({
      start: {
        kind: 'research',
        timeLimitMs: 5000,
        deadline: '2026-01-01T01:00:00.000Z',
      },
      now,
    });

    expect(allowed).toBe(5000);
  });

  it('caps research at the deadline when it comes first', () => {
    const allowed = runTimeLimit.timeAllowed({
      start: {
        kind: 'research',
        timeLimitMs: 60_000,
        deadline: '2026-01-01T00:00:10.000Z',
      },
      now,
    });

    expect(allowed).toBe(10_000);
  });
});
