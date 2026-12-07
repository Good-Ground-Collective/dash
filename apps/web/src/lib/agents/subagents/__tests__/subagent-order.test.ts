import { describe, expect, it } from 'vitest';
import { SampleAgentSessions } from '#lib/agents/__tests__/support/sample-agent-sessions.ts';
import { SubagentOrder } from '#lib/agents/subagents/subagent-order.ts';

class Ids {
  static of(subagents: readonly { agentId: string }[]): string[] {
    return subagents.map((subagent) => subagent.agentId);
  }
}

describe('SubagentOrder', () => {
  it('lists the oldest start first, whatever order they arrive in', () => {
    const subagents = [
      SampleAgentSessions.subagent('newest', { minutes: 1 }),
      SampleAgentSessions.subagent('oldest', { minutes: 30 }),
      SampleAgentSessions.subagent('middle', { minutes: 10 }),
    ];

    expect(Ids.of(SubagentOrder.oldestFirst(subagents))).toEqual([
      'oldest',
      'middle',
      'newest',
    ]);
  });

  it('orders subagents that started together by id', () => {
    const subagents = [
      SampleAgentSessions.subagent('b', { minutes: 5 }),
      SampleAgentSessions.subagent('c', { minutes: 5 }),
      SampleAgentSessions.subagent('a', { minutes: 5 }),
    ];

    expect(Ids.of(SubagentOrder.oldestFirst(subagents))).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('keeps every subagent and leaves the input untouched', () => {
    const subagents = Array.from({ length: 1703 }, (_, index) =>
      SampleAgentSessions.subagent(`agent-${index}`, { minutes: index }),
    );

    const ordered = SubagentOrder.oldestFirst(subagents);

    expect(ordered).toHaveLength(1703);
    expect(ordered[0]?.agentId).toBe('agent-1702');
    expect(subagents[0]?.agentId).toBe('agent-0');
  });
});
