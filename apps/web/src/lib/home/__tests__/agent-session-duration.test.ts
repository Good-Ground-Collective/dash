import { describe, expect, it } from 'vitest';
import { SampleAgentSessions } from '#lib/agents/__tests__/support/sample-agent-sessions.ts';
import { AgentSessionDuration } from '#lib/home/agent-session-duration.ts';

const minute = 60 * 1000;

describe('AgentSessionDuration', () => {
  it('runs from the first heartbeat to the last', () => {
    const session = SampleAgentSessions.session('one', {
      parent: { status: 'complete', minutes: 5 },
    });

    expect(AgentSessionDuration.of(session)).toBe(30 * minute);
  });

  it('is unknown while only subagents have reported', () => {
    const session = SampleAgentSessions.session('one', { parent: null });

    expect(AgentSessionDuration.of(session)).toBeNull();
  });

  it.each([
    [20_000, 'under a minute'],
    [12 * minute, '12 min'],
    [120 * minute, '2 h'],
    [65 * minute, '1 h 5 min'],
  ])('words %d ms as %s', (milliseconds, words) => {
    expect(AgentSessionDuration.label(milliseconds)).toBe(words);
  });
});
