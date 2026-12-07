import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { bench } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';

let served: QuestionsHarness;
let questionId: string;
let itemId: string;

let dashChoice: string;

beforeEach(async () => {
  served = await QuestionsHarness.start();
  await served.useBenchKey(bench);
  const message = AgentQuestionFixtures.message();
  await served.deliverAsBench([message]);
  questionId = message.id;
  itemId = await served.itemOf(questionId);
  dashChoice = AgentQuestionFixtures.answerBody(questionId);
});

afterEach(async () => {
  await served.stop();
});

describe('POST /api/needs-you/:id/answer answering', () => {
  it('answers the agent.answer envelope and settles the question, its item and the owner', async () => {
    const response = await served.answer({ itemId, payload: dashChoice });

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      kind: 'agent.answer',
      schemaVersion: '1.1',
      payload: {
        questionId,
        sessionId: AgentQuestionFixtures.SESSION,
        outcome: 'answered',
        answeredIn: 'dash',
        answers: [
          {
            question: 'Which approach should the widget cache use?',
            selected: ['In memory'],
          },
        ],
      },
    });

    const stored = await served.questions.find(questionId);
    expect(stored).toMatchObject({
      status: 'answered',
      answeredIn: 'dash',
      answeredByUserId: served.accounts.personIdOf({
        email: 'ada@example.com',
      }),
    });
    expect(await served.openNeedsYou()).toEqual([]);

    const types = served.published.map((event) => event.type);
    expect(types).toContain('needs-you.resolved');
    expect(types).toContain('question.closed');
  });
});

describe('POST /api/needs-you/:id/answer telling the owner', () => {
  it('tells the owner the question closed in Dash with the winning answers', async () => {
    await served.answer({ itemId, payload: dashChoice });

    expect(
      served.published.find((event) => event.type === 'question.closed'),
    ).toMatchObject({
      audience: {
        kind: 'person',
        userId: served.accounts.personIdOf({ email: 'ada@example.com' }),
      },
      data: {
        questionId,
        outcome: 'answered',
        answeredIn: 'dash',
        answers: [
          {
            question: 'Which approach should the widget cache use?',
            selected: ['In memory'],
          },
        ],
      },
    });
  });

  it('keeps the other text an answer carries beside its labels', async () => {
    const response = await served.answer({
      itemId,
      payload: JSON.stringify({
        questionId,
        answers: [{ selected: [], other: 'Use Redis' }],
      }),
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      payload: { answers: [{ selected: [], other: 'Use Redis' }] },
    });
  });
});

describe('POST /api/needs-you/:id/answer a closed question', () => {
  it('answers 409 with the winning answer to a second device', async () => {
    await served.answer({ itemId, payload: dashChoice });

    const second = await served.answer({
      itemId,
      payload: AgentQuestionFixtures.answerBody(questionId, ['On disk']),
    });

    expect(second).toMatchObject({
      statusCode: 409,
      body: {
        code: 'QUESTION_CLOSED',
        closed: {
          outcome: 'answered',
          answeredIn: 'dash',
          answers: [
            {
              question: 'Which approach should the widget cache use?',
              selected: ['In memory'],
            },
          ],
        },
      },
    });
  });

  it.each([
    ['answered in the terminal', 'answered', 'terminal'],
    ['withdrawn', 'withdrawn', 'terminal'],
  ] as const)(
    'answers 409 with how a question %s ended',
    async (_, outcome, place) => {
      await served.questions.close(questionId, outcome, place);

      const response = await served.answer({ itemId, payload: dashChoice });

      expect(response).toMatchObject({
        statusCode: 409,
        body: { closed: { outcome, answeredIn: place } },
      });
    },
  );

  it('answers 409 for a question Dash cancelled', async () => {
    await served.questions.close(questionId, 'cancelled', null);

    const response = await served.answer({ itemId, payload: dashChoice });

    expect(response).toMatchObject({
      statusCode: 409,
      body: { closed: { outcome: 'cancelled', answeredIn: null } },
    });
  });
});

describe('POST /api/needs-you/:id/answer a question that cannot be answered', () => {
  it('answers 404 for an item with no question, and for one that does not exist', async () => {
    await served.questions.linkNeedsYouItem({
      id: questionId,
      needsYouItemId: crypto.randomUUID(),
    });

    const withoutQuestion = await served.answer({
      itemId,
      payload: dashChoice,
    });
    const missing = await served.answer({
      itemId: crypto.randomUUID(),
      payload: dashChoice,
    });

    expect([withoutQuestion.statusCode, missing.statusCode]).toEqual([
      404, 404,
    ]);
  });

  it.each([
    [
      'a label that is not offered',
      { answers: [{ selected: ['In the cloud'] }] },
    ],
    [
      'two labels for a single-select question',
      { answers: [{ selected: ['In memory', 'On disk'] }] },
    ],
    ['too few entries', { answers: [] }],
    [
      'too many entries',
      { answers: [{ selected: ['In memory'] }, { selected: [] }] },
    ],
  ])('answers 400 for %s and leaves the question open', async (_, body) => {
    const response = await served.answer({
      itemId,
      payload: JSON.stringify({ questionId, ...body }),
    });

    expect(response.statusCode).toBe(400);
    expect((await served.questions.find(questionId))?.status).toBe('open');
  });
});

describe('POST /api/needs-you/:id/answer who may answer', () => {
  it('answers 401 without a session, to an API key and to a service principal holding a session', async () => {
    const authorization = await served.authorizationFor({
      kind: 'agent',
      name: 'Rook',
      agentName: 'rook',
      description: 'Reviews pull requests',
      scopes: ['heartbeat:write'],
    });
    const principal = served.accounts.tables.user.find(
      (user) => user.name === 'Rook',
    );
    const forged = await served.accounts.forgeSession({
      userId: principal?.id ?? '',
    });

    const responses = await Promise.all([
      served.answer({ itemId, payload: dashChoice, headers: { cookie: '' } }),
      served.answer({
        itemId,
        payload: dashChoice,
        headers: { cookie: '', authorization },
      }),
      served.answer({
        itemId,
        payload: dashChoice,
        headers: { cookie: forged },
      }),
    ]);

    expect(responses.map(({ statusCode }) => statusCode)).toEqual([
      401, 401, 401,
    ]);
    expect((await served.questions.find(questionId))?.status).toBe('open');
  });

  it('answers 403 to a person who does not own the reporting key', async () => {
    const grace = await served.accounts.signIn({ email: 'grace@example.com' });

    const response = await served.answer({
      itemId,
      payload: dashChoice,
      headers: { cookie: grace },
    });

    expect(response.statusCode).toBe(403);
    expect((await served.questions.find(questionId))?.status).toBe('open');
  });
});

describe('POST /api/needs-you/:id/answer browser writes', () => {
  it('answers 415 to a body that is not JSON', async () => {
    const response = await served.answer({
      itemId,
      payload: dashChoice,
      headers: { 'content-type': 'text/plain' },
    });

    expect(response.statusCode).toBe(415);
    expect((await served.questions.find(questionId))?.status).toBe('open');
  });

  it.each([
    ['another origin', { origin: 'https://evil.example' }],
    ['no origin', { origin: undefined }],
  ])('answers 403 to a request from %s', async (_, headers) => {
    const response = await served.answer({
      itemId,
      payload: dashChoice,
      headers,
    });

    expect(response.statusCode).toBe(403);
    expect((await served.questions.find(questionId))?.status).toBe('open');
  });
});

describe('POST /api/needs-you/:id/answer a session with several questions', () => {
  it('keeps the item listed with the other question until the last one is answered', async () => {
    const newest = AgentQuestionFixtures.message();
    await served.deliverAsBench([newest]);
    served.published.length = 0;

    const first = await served.answer({
      itemId,
      payload: AgentQuestionFixtures.answerBody(newest.id),
    });

    expect(first.statusCode).toBe(200);
    expect(await served.openNeedsYou()).toMatchObject([
      { id: itemId, asks: [{ questionId: questionId }] },
    ]);
    expect(served.published.map((event) => event.type)).toEqual([
      'question.closed',
    ]);

    const second = await served.answer({ itemId, payload: dashChoice });

    expect(second.statusCode).toBe(200);
    expect(await served.openNeedsYou()).toEqual([]);
    expect(served.published.map((event) => event.type)).toEqual([
      'question.closed',
      'needs-you.resolved',
      'question.closed',
    ]);
  });

  it('leaves an unrelated item holding the session slot open', async () => {
    await served.needsYouItems.resolveItem({
      id: itemId,
      reason: 'session_ended',
    });
    const later = AgentQuestionFixtures.message();
    await served.deliverAsBench([later]);
    const laterItemId = await served.itemOf(later.id);
    served.published.length = 0;

    const response = await served.answer({ itemId, payload: dashChoice });

    expect(response.statusCode).toBe(200);
    expect(await served.openNeedsYou()).toMatchObject([{ id: laterItemId }]);
    expect(served.published.map((event) => event.type)).toEqual([
      'question.closed',
    ]);
  });
});
