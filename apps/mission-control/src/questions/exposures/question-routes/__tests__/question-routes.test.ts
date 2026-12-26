import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { bench } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';

let served: QuestionsHarness;
let questionId: string;
let itemId: string;

beforeEach(async () => {
  served = await QuestionsHarness.start();
  await served.useBenchKey(bench);
  const message = AgentQuestionFixtures.message();
  await served.deliverAsBench([message]);
  questionId = message.id;
  itemId = await served.itemOf(questionId);
});

afterEach(async () => {
  await served.stop();
});

class Reads {
  static async of(
    harness: QuestionsHarness,
    props: { questionId: string; cookie?: string },
  ) {
    const response = await harness.app.inject({
      method: 'GET',
      url: `/api/needs-you/${props.questionId}/question`,
      headers: { cookie: props.cookie ?? harness.cookie },
    });
    return { statusCode: response.statusCode, body: response.json() };
  }
}

describe('GET /api/needs-you/:id/question a question of the workspace', () => {
  it('tells how a question answered in Dash ended, with the chosen answer and when', async () => {
    await served.answer({
      itemId,
      payload: AgentQuestionFixtures.answerBody(questionId),
    });

    const response = await Reads.of(served, { questionId });

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      status: 'answered',
      outcome: 'answered',
      answeredIn: 'dash',
      answers: [
        {
          question: 'Which approach should the widget cache use?',
          selected: ['In memory'],
        },
      ],
    });
    expect(response.body.answeredAt).toEqual(expect.any(String));
  });

  it.each([
    ['answered in the terminal', 'answered', 'terminal'],
    ['withdrawn', 'withdrawn', 'terminal'],
  ] as const)(
    'tells how a question %s ended',
    async (_, outcome, answeredIn) => {
      await served.questions.close(questionId, outcome, answeredIn);

      const response = await Reads.of(served, { questionId });

      expect(response.body).toMatchObject({
        status: outcome,
        outcome,
        answeredIn,
      });
      expect(response.body.closedAt).toEqual(expect.any(String));
    },
  );

  it('tells a question Dash cancelled was answered nowhere', async () => {
    await served.questions.close(questionId, 'cancelled', null);

    const response = await Reads.of(served, { questionId });

    expect(response.body).toMatchObject({
      status: 'cancelled',
      outcome: 'cancelled',
      answeredIn: null,
    });
  });

  it('tells a question still open has no outcome', async () => {
    const response = await Reads.of(served, { questionId });

    expect(response.body).toMatchObject({
      status: 'open',
      outcome: null,
      answeredAt: null,
      closedAt: null,
    });
  });
});

describe('GET /api/needs-you/:id/question a question handed to the agent', () => {
  it('tells a question answered in Dash and handed to the agent as answered, with its answers', async () => {
    await served.answer({
      itemId,
      payload: AgentQuestionFixtures.answerBody(questionId),
    });
    await served.questions.markDelivered(served.benchPrincipal(), [questionId]);

    const response = await Reads.of(served, { questionId });

    expect(response.body).toMatchObject({
      status: 'delivered',
      outcome: 'answered',
      answeredIn: 'dash',
      answers: [
        {
          question: 'Which approach should the widget cache use?',
          selected: ['In memory'],
        },
      ],
    });
  });
});

describe('GET /api/needs-you/:id/question someone else asking', () => {
  it('lets a colleague read the question', async () => {
    const grace = await served.accounts.signIn({ email: 'grace@example.com' });

    const response = await Reads.of(served, { questionId, cookie: grace });

    expect(response).toMatchObject({
      statusCode: 200,
      body: { status: 'open', answeredBy: null },
    });
  });

  it('answers 404 to another workspace, open or closed, as it does for a question that does not exist', async () => {
    const grace = await served.accounts.memberOfAnotherWorkspace();
    const open = await Reads.of(served, { questionId, cookie: grace });
    await served.questions.close(questionId, 'withdrawn', 'terminal');
    const closed = await Reads.of(served, { questionId, cookie: grace });
    const missing = await Reads.of(served, {
      questionId: crypto.randomUUID(),
      cookie: grace,
    });

    expect([open, closed, missing].map(({ statusCode }) => statusCode)).toEqual(
      [404, 404, 404],
    );
    expect(closed.body).toEqual(missing.body);
  });

  it('answers 401 without a session', async () => {
    const response = await Reads.of(served, { questionId, cookie: '' });

    expect(response.statusCode).toBe(401);
  });
});
