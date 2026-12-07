import { describe, expect, it } from 'vitest';
import { SampleAgentSessions } from '#lib/agents/__tests__/support/sample-agent-sessions.ts';
import type { AgentStatus } from '#lib/agents/agent-session-contracts.ts';
import { SubagentRollup } from '#lib/agents/subagents/subagent-rollup.ts';

class Many {
  static of(counts: Partial<Record<AgentStatus, number>>) {
    return Object.entries(counts).flatMap(([status, count]) =>
      Array.from({ length: count }, (_, index) =>
        SampleAgentSessions.subagent(`${status}-${index}`, {
          // SAFETY: the keys of `counts` are agent statuses.
          status: status as AgentStatus,
        }),
      ),
    );
  }
}

describe('SubagentRollup', () => {
  it('counts subagents by status, in status order', () => {
    const subagents = Many.of({ complete: 3, working: 12, question: 1 });

    expect(SubagentRollup.phrase(subagents)).toBe(
      '12 working, 1 asking, 3 done',
    );
  });

  it('nests stale subagents in their status so the numbers sum to the total', () => {
    const subagents = [
      ...Many.of({ working: 2, complete: 1 }),
      SampleAgentSessions.subagent('quiet', {
        status: 'working',
        liveness: 'stale',
      }),
      SampleAgentSessions.subagent('late', {
        status: 'complete',
        liveness: 'stale',
      }),
    ];

    expect(SubagentRollup.phrase(subagents)).toBe(
      '3 working (1 stale), 2 done (1 stale)',
    );
  });
});

describe('SubagentRollup with lost subagents', () => {
  it('counts lost subagents apart from working ones', () => {
    const subagents = [
      ...Many.of({ working: 1 }),
      SampleAgentSessions.subagent('gone-1', {
        status: 'working',
        liveness: 'lost',
      }),
      SampleAgentSessions.subagent('gone-2', {
        status: 'working',
        liveness: 'lost',
      }),
    ];

    expect(SubagentRollup.phrase(subagents)).toBe('1 working, 2 lost');
  });

  it('keeps the wording unchanged when none are lost', () => {
    expect(SubagentRollup.phrase(Many.of({ working: 3, complete: 1 }))).toBe(
      '3 working, 1 done',
    );
  });

  it('keeps the top-level counts summing to the subagent total', () => {
    const subagents = [
      ...Many.of({ working: 1, complete: 1 }),
      SampleAgentSessions.subagent('quiet', {
        status: 'working',
        liveness: 'stale',
      }),
      SampleAgentSessions.subagent('gone', {
        status: 'working',
        liveness: 'lost',
      }),
    ];

    const sum = SubagentRollup.phrase(subagents)
      .replace(/\([^)]*\)/g, '')
      .split(',')
      .reduce((total, part) => total + Number.parseInt(part, 10), 0);

    expect(sum).toBe(subagents.length);
  });

  it('says only lost when every subagent is lost', () => {
    const subagents = [
      SampleAgentSessions.subagent('gone', {
        status: 'complete',
        liveness: 'lost',
      }),
    ];

    expect(SubagentRollup.phrase(subagents)).toBe('1 lost');
  });
});

describe('SubagentRollup totals', () => {
  it('says nothing when there are no subagents', () => {
    expect(SubagentRollup.phrase([])).toBe('');
  });

  it('counts the subagents in the singular and the plural', () => {
    expect(SubagentRollup.total(Many.of({ working: 1 }))).toBe('1 subagent');
    expect(SubagentRollup.total(Many.of({ working: 101 }))).toBe(
      '101 subagents',
    );
  });

  it('counts only working, reachable subagents as still working', () => {
    const subagents = [
      ...Many.of({ working: 1, complete: 2, failed: 1 }),
      SampleAgentSessions.subagent('gone', {
        status: 'working',
        liveness: 'lost',
      }),
    ];

    expect(SubagentRollup.working(subagents)).toBe(1);
  });

  it('counts stale working subagents because they are still working', () => {
    const subagents = [
      SampleAgentSessions.subagent('quiet', {
        status: 'working',
        liveness: 'stale',
      }),
      ...Many.of({ complete: 1 }),
    ];

    expect(SubagentRollup.working(subagents)).toBe(1);
  });
});
