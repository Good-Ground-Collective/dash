import { describe, expect, it } from 'vitest';
import { SampleAgentSessions } from '#lib/agents/__tests__/support/sample-agent-sessions.ts';
import { AgentSessionActivity } from '#lib/agents/agent-session-activity.ts';
import { AgentSessions } from '#lib/agents/agent-sessions.ts';
import {
  NeedsYouItemKinds,
  type OpenQuestion,
} from '#lib/needs-you/needs-you-item-kinds.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';

const { session, subagent } = SampleAgentSessions;

const asked = {
  openedAt: '2026-11-27T11:56:00.000Z',
  reportedBy: SampleAgentSessions.REPORTED_BY,
};

/** The open questions of sample items, as the Needs you selection lists them. */
class Open {
  static of(
    ...items: Parameters<typeof SampleNeedsYouItems.question>[0][]
  ): OpenQuestion[] {
    return items.flatMap((item) =>
      NeedsYouItemKinds.openQuestions(SampleNeedsYouItems.question(item)),
    );
  }
}

describe('AgentSessionActivity.waitingOn', () => {
  it('finds the question a session asked by its reporter and session id', () => {
    const questions = Open.of({
      ...asked,
      id: 'b0000000-0000-4000-8000-000000000001',
      sessionId: 'one',
      agentId: null,
    });

    expect(AgentSessionActivity.waitingOn(session('one'), questions)).toBe(
      questions[0],
    );
  });

  it('finds a question one of the session’s subagents asked', () => {
    const questions = Open.of({
      ...asked,
      id: 'b0000000-0000-4000-8000-000000000001',
      sessionId: 'one',
      agentId: 'worker',
    });
    const held = session('one', { subagents: [subagent('worker')] });

    expect(AgentSessionActivity.waitingOn(held, questions)).toBe(questions[0]);
  });

  it('ignores a question from another session or another reporter', () => {
    const questions = Open.of(
      {
        ...asked,
        id: 'b0000000-0000-4000-8000-000000000001',
        sessionId: 'two',
      },
      {
        ...asked,
        id: 'b0000000-0000-4000-8000-000000000002',
        sessionId: 'one',
        reportedBy: '3a1f6d1e-0000-4c1a-9a51-2f1f6a3c0011',
      },
    );

    expect(
      AgentSessionActivity.waitingOn(session('one'), questions),
    ).toBeNull();
  });

  it('takes the first of several open questions', () => {
    const questions = Open.of(
      {
        ...asked,
        id: 'b0000000-0000-4000-8000-000000000001',
        sessionId: 'one',
      },
      {
        ...asked,
        id: 'b0000000-0000-4000-8000-000000000002',
        sessionId: 'one',
      },
    );

    expect(AgentSessionActivity.waitingOn(session('one'), questions)).toBe(
      questions[0],
    );
  });
});

describe('AgentSessionActivity.openQuestionsOf', () => {
  it('takes the newest open ask’s first question and counts every question of a session’s open asks', () => {
    const [newest, older] = [
      {
        question: 'Newest first?',
        header: 'A',
        multiSelect: false,
        options: [{ label: 'Yes' }],
      },
      {
        question: 'Older one?',
        header: 'B',
        multiSelect: false,
        options: [{ label: 'Yes' }],
      },
    ];
    const questions = Open.of({
      ...asked,
      id: 'b0000000-0000-4000-8000-000000000001',
      sessionId: 'one',
      questionIds: [
        'c0000000-0000-4000-8000-000000000002',
        'c0000000-0000-4000-8000-000000000001',
      ],
      questions: [newest, older],
    });
    const mine = AgentSessionActivity.openQuestionsOf(
      session('one'),
      questions,
    );

    expect(mine).toHaveLength(2);
    expect(AgentSessionActivity.waitingOn(session('one'), questions)).toBe(
      questions[0],
    );
    expect(
      AgentSessionActivity.waitingOn(session('one'), questions)?.ask
        .questions[0]?.question,
    ).toBe('Newest first?');
    expect(
      mine.reduce((total, open) => total + open.ask.questions.length, 0),
    ).toBe(4);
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
    const questions = Open.of({
      ...asked,
      id: 'b0000000-0000-4000-8000-000000000001',
      sessionId: 'one',
    });

    expect(sessions.summary(questions)).toEqual({
      working: 2,
      waitingOnYou: 1,
      idle: 1,
    });
  });
});

describe('AgentSessions.summary by session status', () => {
  const openAsk = (sessionId: string): OpenQuestion[] =>
    Open.of({
      ...asked,
      id: 'b0000000-0000-4000-8000-000000000001',
      sessionId,
    });

  it('counts a session stopped on a question as waiting on you, not working', () => {
    const sessions = AgentSessions.of([
      session('one', { parent: { status: 'question' } }),
    ]);

    expect(sessions.summary(openAsk('one'))).toEqual({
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

    expect(sessions.summary(openAsk('one'))).toEqual({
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
