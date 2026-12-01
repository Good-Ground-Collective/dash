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
