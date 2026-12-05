import { describe, expect, it } from 'vitest';
import { SampleAgentSessions } from '#lib/agents/__tests__/support/sample-agent-sessions.ts';
import { AgentSessionActivity } from '#lib/agents/agent-session-activity.ts';
import { AgentSessions } from '#lib/agents/agent-sessions.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';

const { session, subagent } = SampleAgentSessions;
const { question } = SampleNeedsYouItems;

const asked = {
  openedAt: '2026-11-27T11:56:00.000Z',
  reportedBy: SampleAgentSessions.REPORTED_BY,
};

describe('AgentSessionActivity.waitingOn', () => {
  it('finds the question a session asked by its reporter and session id', () => {
    const item = question({
      ...asked,
      id: 'b0000000-0000-4000-8000-000000000001',
      sessionId: 'one',
      agentId: null,
    });

    expect(AgentSessionActivity.waitingOn(session('one'), [item])).toBe(item);
  });

  it('finds a question one of the session’s subagents asked', () => {
    const item = question({
      ...asked,
      id: 'b0000000-0000-4000-8000-000000000001',
      sessionId: 'one',
      agentId: 'worker',
    });
    const held = session('one', { subagents: [subagent('worker')] });

    expect(AgentSessionActivity.waitingOn(held, [item])).toBe(item);
  });

  it('ignores a question from another session or another reporter', () => {
    const items = [
      question({
        ...asked,
        id: 'b0000000-0000-4000-8000-000000000001',
        sessionId: 'two',
      }),
      question({
        ...asked,
        id: 'b0000000-0000-4000-8000-000000000002',
        sessionId: 'one',
        reportedBy: '3a1f6d1e-0000-4c1a-9a51-2f1f6a3c0011',
      }),
    ];

    expect(AgentSessionActivity.waitingOn(session('one'), items)).toBeNull();
  });

  it('takes the first of several open questions', () => {
    const first = question({
      ...asked,
      id: 'b0000000-0000-4000-8000-000000000001',
      sessionId: 'one',
    });
    const second = question({
      ...asked,
      id: 'b0000000-0000-4000-8000-000000000002',
      sessionId: 'one',
    });

    expect(
      AgentSessionActivity.waitingOn(session('one'), [first, second]),
    ).toBe(first);
  });
});

describe('AgentSessions.summary', () => {
  it('counts working, idle and waiting sessions, with a waiting session that still works counted in both', () => {
    const sessions = AgentSessions.of([
      session('one'),
      session('two'),
      session('three', { parent: { status: 'waiting' } }),
      session('four', { parent: { status: 'working', liveness: 'stale' } }),
    ]);
    const item = question({
      ...asked,
      id: 'b0000000-0000-4000-8000-000000000001',
      sessionId: 'one',
    });

    expect(sessions.summary([item])).toEqual({
      working: 2,
      waitingOnYou: 1,
      idle: 1,
    });
  });
});

describe('AgentSessions.summary by session status', () => {
  const openAsk = (sessionId: string): ReturnType<typeof question> =>
    question({
      ...asked,
      id: 'b0000000-0000-4000-8000-000000000001',
      sessionId,
    });

  it('counts a session stopped on a question as waiting on you, not working', () => {
    const sessions = AgentSessions.of([
      session('one', { parent: { status: 'question' } }),
    ]);

    expect(sessions.summary([openAsk('one')])).toEqual({
      working: 0,
      waitingOnYou: 1,
      idle: 0,
    });
  });

  it('counts a blocked session as neither working nor waiting on you', () => {
    const sessions = AgentSessions.of([
      session('one', { parent: { status: 'blocked' } }),
    ]);

    expect(sessions.summary([])).toEqual({
      working: 0,
      waitingOnYou: 0,
      idle: 0,
    });
  });

  it('counts a working session with an open ask in both', () => {
    const sessions = AgentSessions.of([session('one')]);

    expect(sessions.summary([openAsk('one')])).toEqual({
      working: 1,
      waitingOnYou: 1,
      idle: 0,
    });
  });

  it('counts a waiting session as idle only', () => {
    const sessions = AgentSessions.of([
      session('one', { parent: { status: 'waiting' } }),
    ]);

    expect(sessions.summary([])).toEqual({
      working: 0,
      waitingOnYou: 0,
      idle: 1,
    });
  });

  it('counts a session only its subagents have reported as not working, as its row shows it', () => {
    const sessions = AgentSessions.of([
      session('one', { parent: null, subagents: [subagent('worker')] }),
    ]);

    expect(sessions.summary([])).toEqual({
      working: 0,
      waitingOnYou: 0,
      idle: 0,
    });
  });
});
