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

describe('POST /api/needs-you/:id/answer the question the person saw', () => {
  it('answers 400 for a body without a question id and leaves the question open', async () => {
    const response = await served.answer({
      itemId,
      payload: JSON.stringify({ answers: [{ selected: ['In memory'] }] }),
    });

    expect(response.statusCode).toBe(400);
    expect((await served.questions.find(questionId))?.status).toBe('open');
  });

  it('answers 404 for a question id that does not exist or is linked to another item', async () => {
    const other = AgentQuestionFixtures.message();
    await served.deliverAsBench([other], 'seth-laptop');
    await served.questions.linkNeedsYouItem({
      id: other.id,
      needsYouItemId: crypto.randomUUID(),
    });

    const unknown = await served.answer({
      itemId,
      payload: AgentQuestionFixtures.answerBody(crypto.randomUUID()),
    });
    const elsewhere = await served.answer({
      itemId,
      payload: AgentQuestionFixtures.answerBody(other.id),
    });

    expect([unknown.statusCode, elsewhere.statusCode]).toEqual([404, 404]);
    expect((await served.questions.find(questionId))?.status).toBe('open');
    expect((await served.questions.find(other.id))?.status).toBe('open');
  });
});

describe('POST /api/needs-you/:id/answer a stale submission', () => {
  it('answers 409 with the answered question to a stale submission, leaves the other question open, and answers the other when its id is sent', async () => {
    const second = AgentQuestionFixtures.message();
    await served.deliverAsBench([second]);
    await served.answer({
      itemId,
      payload: AgentQuestionFixtures.answerBody(questionId),
    });

    const stale = await served.answer({
      itemId,
      payload: AgentQuestionFixtures.answerBody(questionId, ['On disk']),
    });

    expect(stale).toMatchObject({
      statusCode: 409,
      body: {
        closed: {
          outcome: 'answered',
          answeredIn: 'dash',
          answers: [{ selected: ['In memory'] }],
        },
      },
    });
    expect(await served.questions.find(second.id)).toMatchObject({
      status: 'open',
      answer: null,
    });

    const fresh = await served.answer({
      itemId,
      payload: AgentQuestionFixtures.answerBody(second.id, ['On disk']),
    });

    expect(fresh.statusCode).toBe(200);
    expect(fresh.body).toMatchObject({
      payload: { questionId: second.id, answers: [{ selected: ['On disk'] }] },
    });
  });
});
