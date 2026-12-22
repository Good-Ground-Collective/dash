import { describe, expect, it } from 'vitest';

import { ChatRunLimits } from '#src/run/services/task-run/chat-run-limits.ts';

const now = Date.parse('2026-01-01T00:00:00.000Z');
const limits = new ChatRunLimits();

describe('ChatRunLimits', () => {
  it('gives a chat no time limit, however near its deadline', () => {
    const allowed = limits.timeAllowed({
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
    const allowed = limits.timeAllowed({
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
    const allowed = limits.timeAllowed({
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
