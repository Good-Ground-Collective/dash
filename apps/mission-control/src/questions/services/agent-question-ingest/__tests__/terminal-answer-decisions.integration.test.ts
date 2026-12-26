import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { bench } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let served: QuestionsHarness;

beforeEach(async () => {
  served = await QuestionsHarness.start();
  await served.useBenchKey(bench);
});

afterEach(async () => {
  await served.stop();
});

/** The messages a hook sends about a routed question, and the decisions that come of them. */
class TerminalAsk {
  static withdraw(questionId: string) {
    return AgentQuestionFixtures.terminalMessage(questionId, {
      outcome: 'withdrawn',
      reason: 'agent',
    });
  }

  static choose(questionId: string) {
    return AgentQuestionFixtures.terminalMessage(questionId, {
      answers: AgentQuestionFixtures.routedAskAnswers(),
    });
  }

  static async decisions() {
    const notes = await served.missionNotes.listForScope({
      workspaceId: foundingWorkspaceId,
      repository: 'acme/widgets',
      scopeKind: 'epic',
      scopeId: '978',
    });

    return notes.toSorted(
      (a, b) => (a.questionIndex ?? 0) - (b.questionIndex ?? 0),
    );
  }
}

describe('a question answered in the terminal after the hook withdrew it', () => {
  it('a terminal answer in a mission stores one decision per part', async () => {
    const asked = AgentQuestionFixtures.routedAskMessage();
    await served.deliverAsBench([asked]);
    await served.deliverAsBench([TerminalAsk.withdraw(asked.id)]);

    const response = await served.deliverAsBench([
      TerminalAsk.choose(asked.id),
    ]);

    expect(response.body).toEqual({
      results: [{ outcome: 'created', questionId: asked.id }],
    });
    expect(await served.questions.find(asked.id)).toMatchObject({
      status: 'answered',
      answeredIn: 'terminal',
    });
    expect(await TerminalAsk.decisions()).toMatchObject([
      {
        kind: 'decision',
        fields: { choice: 'On disk' },
        author: { kind: 'owner', answeredIn: 'terminal', questionId: asked.id },
        questionIndex: 0,
      },
      {
        kind: 'decision',
        fields: { choice: 'Behind the API' },
        author: { kind: 'owner', answeredIn: 'terminal', questionId: asked.id },
        questionIndex: 1,
      },
    ]);
    expect(served.eventsOf('question.closed')).toMatchObject([
      { data: { outcome: 'withdrawn', answeredIn: 'terminal' } },
      { data: { outcome: 'answered', answeredIn: 'terminal' } },
    ]);
  });
});

describe('a terminal answer sent twice', () => {
  it('a second copy stores none', async () => {
    const asked = AgentQuestionFixtures.routedAskMessage();
    await served.deliverAsBench([
      asked,
      TerminalAsk.withdraw(asked.id),
      TerminalAsk.choose(asked.id),
    ]);

    const again = await served.deliverAsBench([TerminalAsk.choose(asked.id)]);

    expect(again.body).toEqual({
      results: [{ outcome: 'duplicate', questionId: asked.id }],
    });
    expect(await TerminalAsk.decisions()).toHaveLength(2);
    expect(served.eventsOf('question.closed')).toHaveLength(2);
  });
});

describe('a terminal answer that makes no decision', () => {
  it('no decision without a mission link', async () => {
    const asked = AgentQuestionFixtures.routedAskMessage({ links: undefined });
    await served.deliverAsBench([asked, TerminalAsk.withdraw(asked.id)]);

    const response = await served.deliverAsBench([
      TerminalAsk.choose(asked.id),
    ]);

    expect(response.body).toEqual({
      results: [{ outcome: 'created', questionId: asked.id }],
    });
    expect(await served.questions.find(asked.id)).toMatchObject({
      status: 'answered',
      answeredIn: 'terminal',
    });
    expect(served.missionNotes.size()).toBe(0);
  });

  it('no decision for a permission ask', async () => {
    const permission = AgentQuestionFixtures.permissionMessage();
    const asked = {
      ...permission,
      schemaVersion: '1.3' as const,
      payload: {
        ...permission.payload,
        toolUseId: 'toolu_01ABC123',
        links: { epic: 'acme/widgets#978' },
      },
    };
    await served.deliverAsBench([asked, TerminalAsk.withdraw(asked.id)]);

    await served.deliverAsBench([
      AgentQuestionFixtures.terminalMessage(asked.id, {
        answers: [
          {
            question: 'Allow Bash to run this command?',
            selected: ['Allow once'],
          },
        ],
      }),
    ]);

    expect(served.missionNotes.size()).toBe(0);
  });

  it('answers duplicate for a question a session end cancelled', async () => {
    const asked = AgentQuestionFixtures.routedAskMessage();
    await served.deliverAsBench([asked]);
    await served.questions.close(asked.id, 'cancelled', null);

    const response = await served.deliverAsBench([
      TerminalAsk.choose(asked.id),
    ]);

    expect(response.body).toEqual({
      results: [{ outcome: 'duplicate', questionId: asked.id }],
    });
    expect((await served.questions.find(asked.id))?.status).toBe('cancelled');
    expect(served.missionNotes.size()).toBe(0);
  });
});
