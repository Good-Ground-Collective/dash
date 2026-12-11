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

let askId: string;
let askItemId: string;

beforeEach(async () => {
  const ask = AgentQuestionFixtures.permissionMessage();
  await served.deliverAsBench([
    { ...ask, payload: { ...ask.payload, sessionId: 'session-permission' } },
  ]);
  askId = ask.id;
  askItemId = await served.itemOf(askId);
});

describe('POST /api/needs-you/:id/answer deciding a permission ask', () => {
  it('allows once and fills answers for older readers', async () => {
    const response = await served.answer({
      itemId: askItemId,
      payload: AgentQuestionFixtures.decisionBody(askId, {
        behavior: 'allow',
      }),
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      payload: {
        outcome: 'answered',
        answeredIn: 'dash',
        decision: { behavior: 'allow' },
        answers: [
          {
            question: 'Allow Bash to run this command?',
            selected: ['Allow once'],
          },
        ],
      },
    });
    expect((await served.questions.find(askId))?.status).toBe('answered');
  });

  it('denies with a note, which travels as the decision note and as other', async () => {
    const response = await served.answer({
      itemId: askItemId,
      payload: AgentQuestionFixtures.decisionBody(askId, {
        behavior: 'deny',
        note: 'Use the dev database instead.',
      }),
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      payload: {
        decision: { behavior: 'deny', note: 'Use the dev database instead.' },
        answers: [
          { selected: ['Deny'], other: 'Use the dev database instead.' },
        ],
      },
    });
  });
});

describe('POST /api/needs-you/:id/answer refusing a permission answer', () => {
  it('answers 400 without a decision and leaves the ask open', async () => {
    const response = await served.answer({
      itemId: askItemId,
      payload: JSON.stringify({
        questionId: askId,
        answers: [{ selected: ['Allow once'] }],
      }),
    });

    expect(response).toMatchObject({
      statusCode: 400,
      body: { code: 'ANSWER_DECISION_REQUIRED' },
    });
    expect((await served.questions.find(askId))?.status).toBe('open');
  });

  it('answers 400 to a note on allow and leaves the ask open', async () => {
    const response = await served.answer({
      itemId: askItemId,
      payload: AgentQuestionFixtures.decisionBody(askId, {
        behavior: 'allow',
        note: 'Go ahead.',
      }),
    });

    expect(response.statusCode).toBe(400);
    expect((await served.questions.find(askId))?.status).toBe('open');
  });

  it('answers 400 to a decision on a question that is not a permission ask', async () => {
    const response = await served.answer({
      itemId,
      payload: AgentQuestionFixtures.decisionBody(questionId, {
        behavior: 'allow',
      }),
    });

    expect(response).toMatchObject({
      statusCode: 400,
      body: { code: 'ANSWER_DECISION_NOT_ASKED' },
    });
    expect((await served.questions.find(questionId))?.status).toBe('open');
  });
});

describe('POST /api/needs-you/:id/answer an expired permission ask', () => {
  it('answers 409 in the closed shape and leaves the ask for the hook to withdraw', async () => {
    const expired = AgentQuestionFixtures.permissionMessage({
      emittedMinutesAgo: 30,
      lifetimeMinutes: 15,
    });
    await served.deliverAsBench([
      {
        ...expired,
        payload: { ...expired.payload, sessionId: 'session-late' },
      },
    ]);
    const expiredItemId = await served.itemOf(expired.id);

    const response = await served.answer({
      itemId: expiredItemId,
      payload: AgentQuestionFixtures.decisionBody(expired.id, {
        behavior: 'allow',
      }),
    });

    expect(response).toMatchObject({
      statusCode: 409,
      body: {
        code: 'QUESTION_CLOSED',
        closed: { outcome: 'withdrawn', answeredIn: null },
      },
    });
    expect((await served.questions.find(expired.id))?.status).toBe('open');
  });
});
