import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  bench,
  otherBench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { DepartedOwnerCases } from '#src/questions/__tests__/support/cases/departed-owner-cases.ts';
import { PermissionAskCases } from '#src/questions/__tests__/support/cases/permission-ask-cases.ts';
import { SharedQuestionSettlingCases } from '#src/questions/__tests__/support/cases/shared-question-settling-cases.ts';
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

const question = AgentQuestionFixtures.message;
const terminal = AgentQuestionFixtures.terminalMessage;
const session = AgentQuestionFixtures.SESSION;

describe('agent.answer answered in the terminal', () => {
  it('closes the question without ever delivering it, resolves its item and tells the owner', async () => {
    const { id, itemId } = await served.ask();

    const response = await served.deliverAsBench([
      terminal(id, { outcome: 'answered' }),
    ]);

    expect(response.body).toEqual({
      results: [{ outcome: 'created', questionId: id }],
    });
    const stored = await served.questions.find(id);
    expect(stored).toMatchObject({
      status: 'answered',
      answeredIn: 'terminal',
    });
    expect(
      await served.questions.claimAnswered(stored?.principalId ?? ''),
    ).toEqual([]);
    expect(await served.openNeedsYou()).toEqual([]);
    expect(served.eventsOf('needs-you.resolved')).toMatchObject([
      {
        audience: { kind: 'person', userId: served.ownerId() },
        data: { id: itemId },
      },
    ]);
    expect(served.eventsOf('question.closed')).toEqual([
      {
        type: 'question.closed',
        audience: {
          kind: 'person',
          userId: served.ownerId(),
          workspaceId: foundingWorkspaceId,
        },
        data: {
          questionId: id,
          sessionId: session,
          needsYouItemId: itemId,
          outcome: 'answered',
          answeredIn: 'terminal',
          reason: null,
        },
      },
    ]);
  });
});

describe('agent.answer withdrawn', () => {
  it('closes the question the agent withdrew, with no reason', async () => {
    const { id, itemId } = await served.ask();

    const response = await served.deliverAsBench([
      terminal(id, { outcome: 'withdrawn' }),
    ]);

    expect(response.body).toEqual({
      results: [{ outcome: 'created', questionId: id }],
    });
    expect(await served.questions.find(id)).toMatchObject({
      status: 'withdrawn',
      answeredIn: 'terminal',
    });
    expect(await served.openNeedsYou()).toEqual([]);
    expect(served.eventsOf('question.closed')).toMatchObject([
      { data: { needsYouItemId: itemId, outcome: 'withdrawn', reason: null } },
    ]);
  });

  it.each(['away-off', 'agent'] as const)(
    'carries the withdrawal reason %s on the closed event',
    async (reason) => {
      const { id } = await served.ask();

      await served.deliverAsBench([
        terminal(id, { outcome: 'withdrawn', reason }),
      ]);

      expect(served.eventsOf('question.closed')).toMatchObject([
        { data: { outcome: 'withdrawn', answeredIn: 'terminal', reason } },
      ]);
    },
  );
});

describe('agent.answer repeated or shared', () => {
  it('answers the same message again as a duplicate and announces nothing more', async () => {
    const { id } = await served.ask();
    const message = terminal(id, { outcome: 'withdrawn' });
    await served.deliverAsBench([message]);
    const announced = served.published.length;

    const again = await served.deliverAsBench([message]);

    expect(again.body).toEqual({
      results: [{ outcome: 'duplicate', questionId: id }],
    });
    expect(served.published).toHaveLength(announced);
  });

  it('leaves the item waiting while another question linked to it is still open', async () => {
    const first = await served.ask();
    const second = question();
    await served.deliverAsBench([second]);

    await served.deliverAsBench([terminal(first.id, { outcome: 'answered' })]);

    const items = await served.openNeedsYou();
    expect(items.map(({ id }) => id)).toEqual([first.itemId]);
    expect(served.eventsOf('needs-you.resolved')).toEqual([]);
    expect(served.eventsOf('question.closed')).toHaveLength(1);

    await served.deliverAsBench([terminal(second.id, { outcome: 'answered' })]);

    expect(await served.openNeedsYou()).toEqual([]);
    expect(served.eventsOf('needs-you.resolved')).toHaveLength(1);
  });
});

describe('agent.answer for a question that is not the caller’s', () => {
  it('answers a missing question and another principal’s the same way, and leaves the other’s open', async () => {
    const { id } = await served.ask();
    const stranger = await served.deliver({
      reporterName: 'other-laptop',
      authorization: await served.authorizationFor(otherBench),
      messages: [terminal(id, { outcome: 'withdrawn' })],
    });
    const missing = await served.deliverAsBench([
      terminal(question().id, { outcome: 'withdrawn' }),
    ]);

    const invalid = {
      results: [{ outcome: 'invalid', reason: 'unknown-question', issues: [] }],
    };
    expect(stranger.body).toEqual(invalid);
    expect(missing.body).toEqual(invalid);
    expect(await served.questions.find(id)).toMatchObject({ status: 'open' });
    expect(served.eventsOf('question.closed')).toEqual([]);
  });

  it.each([
    ['answered in Dash', { answeredIn: 'dash' }],
    ['cancelled', { outcome: 'cancelled' }],
  ] as const)(
    'refuses an agent.answer that says %s, which only Dash or the relay can say',
    async (_label, changes) => {
      const { id } = await served.ask();

      const response = await served.deliverAsBench([
        terminal(id, { outcome: 'withdrawn', ...changes }),
      ]);

      expect(response.body).toMatchObject({
        results: [{ outcome: 'invalid', reason: 'malformed' }],
      });
      expect(await served.questions.find(id)).toMatchObject({ status: 'open' });
    },
  );
});

describe('an agent.answer that says refused', () => {
  it('is refused, since only the relay writes a refusal and only into an inbox', async () => {
    const { id } = await served.ask();

    const response = await served.deliverAsBench([
      terminal(id, {
        outcome: 'refused',
        issues: [],
      }),
    ]);

    expect(response.body).toMatchObject({
      results: [{ outcome: 'invalid', reason: 'malformed' }],
    });
    expect(await served.questions.find(id)).toMatchObject({ status: 'open' });
  });
});

describe('agent.answer after the question was closed', () => {
  it('keeps the Dash answer when the agent then withdraws, and answers a duplicate', async () => {
    const { id } = await served.ask();
    const dashAnswer = AgentQuestionFixtures.answerMessage(id);
    await served.questions.answer(id, dashAnswer, served.ownerId());

    const response = await served.deliverAsBench([
      terminal(id, { outcome: 'withdrawn' }),
    ]);

    expect(response.body).toEqual({
      results: [{ outcome: 'duplicate', questionId: id }],
    });
    expect(await served.questions.find(id)).toMatchObject({
      status: 'answered',
      answeredIn: 'dash',
      answer: dashAnswer,
    });
    expect(served.eventsOf('question.closed')).toEqual([]);
  });

  it('answers a duplicate for a question the session ending already cancelled', async () => {
    const { id } = await served.ask();
    await served.heartbeatAsBench({ sessionId: session, status: 'complete' });

    const response = await served.deliverAsBench([
      terminal(id, { outcome: 'answered' }),
    ]);

    expect(response.body).toEqual({
      results: [{ outcome: 'duplicate', questionId: id }],
    });
    expect(await served.questions.find(id)).toMatchObject({
      status: 'cancelled',
    });
  });
});

describe('a session that ends', () => {
  it.each(['complete', 'failed', 'error'] as const)(
    'cancels its open questions when a heartbeat says %s, and tells the owner each closed',
    async (status) => {
      const { id, itemId } = await served.ask();
      const elsewhere = question();
      elsewhere.payload.sessionId = 'another-session';
      await served.deliverAsBench([elsewhere]);

      await served.heartbeatAsBench({ sessionId: session, status });

      expect(await served.questions.find(id)).toMatchObject({
        status: 'cancelled',
        answeredIn: null,
      });
      expect(await served.questions.find(elsewhere.id)).toMatchObject({
        status: 'open',
      });
      expect(served.eventsOf('question.closed')).toEqual([
        {
          type: 'question.closed',
          audience: {
            kind: 'person',
            userId: served.ownerId(),
            workspaceId: foundingWorkspaceId,
          },
          data: {
            questionId: id,
            sessionId: session,
            needsYouItemId: itemId,
            outcome: 'cancelled',
            answeredIn: null,
            reason: null,
          },
        },
      ]);
    },
  );

  it('leaves its questions open on a heartbeat that does not end it', async () => {
    const { id } = await served.ask();

    await served.heartbeatAsBench({ sessionId: session, status: 'working' });

    expect(await served.questions.find(id)).toMatchObject({ status: 'open' });
    expect(served.eventsOf('question.closed')).toEqual([]);
  });
});

SharedQuestionSettlingCases.define();
PermissionAskCases.define();
DepartedOwnerCases.define();
