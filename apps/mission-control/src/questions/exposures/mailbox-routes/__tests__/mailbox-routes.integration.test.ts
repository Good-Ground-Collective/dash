import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  bench,
  otherBench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { AnswerHandoffRequests } from '#src/questions/__tests__/support/answer-handoff-requests.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';

let served: QuestionsHarness;
let handoff: AnswerHandoffRequests;
let adaKey: string;
let graceKey: string;
let adaId: string;
let graceId: string;

beforeEach(async () => {
  served = await QuestionsHarness.start();
  await served.useBenchKey(bench);
  handoff = new AnswerHandoffRequests({ served });
  adaKey = served.benchKey();
  const graceCookie = await served.accounts.signIn({
    email: 'grace@example.com',
  });
  const created = await served.accounts.createAccount({
    cookie: graceCookie,
    account: otherBench,
  });
  graceKey = `Bearer ${created.apiKey.secret}`;
  adaId = served.accounts.personIdOf({ email: 'ada@example.com' });
  graceId = served.accounts.personIdOf({ email: 'grace@example.com' });
});

afterEach(async () => {
  await served.stop();
});

const question = AgentQuestionFixtures.message;
const session = AgentQuestionFixtures.SESSION;

describe('POST /api/agents/:reporterName/mailbox results', () => {
  it('answers one result per message in order, so a bad one does not block the rest', async () => {
    const first = question();
    const last = question();

    const response = await served.deliverAsBench([
      first,
      { kind: 'example.ping' },
      last,
    ]);

    expect(response.body).toEqual({
      results: [
        { outcome: 'created', questionId: first.id },
        { outcome: 'invalid', reason: 'unknown-kind', issues: [] },
        { outcome: 'created', questionId: last.id },
      ],
    });
  });

  it('answers an agent.answer for a question that was never stored as invalid', async () => {
    const answer = AgentQuestionFixtures.terminalMessage(question().id);

    const response = await served.deliverAsBench([answer]);

    expect(response.body).toEqual({
      results: [{ outcome: 'invalid', reason: 'unknown-question', issues: [] }],
    });
  });
});

describe('POST /api/agents/:reporterName/mailbox unknown fields', () => {
  it('refuses unknown fields that add over 64 KiB, even under the per-envelope cap', async () => {
    const padded = { ...question(), pad: 'x'.repeat(64 * 1024 + 1) };

    const response = await served.deliverAsBench([padded]);

    expect(response.body).toMatchObject({
      results: [{ outcome: 'invalid', reason: 'too-large' }],
    });
    expect(served.questions.size()).toBe(0);
  });

  it('takes a small unknown field', async () => {
    const message = {
      ...question(),
      futureField: { note: 'from a newer writer' },
    };

    const response = await served.deliverAsBench([message]);

    expect(response.body).toEqual({
      results: [{ outcome: 'created', questionId: message.id }],
    });
  });
});

describe('POST /api/agents/:reporterName/mailbox recommended labels', () => {
  it('answers a recommended label that is not an option as invalid', async () => {
    const message = question();
    const [first] = message.payload.questions;
    if (first === undefined) throw new Error('The fixture asks a question');
    first.recommended = 'Somewhere else';

    const response = await served.deliverAsBench([message]);

    expect(response.body).toMatchObject({
      results: [
        {
          outcome: 'invalid',
          reason: 'malformed',
          issues: [{ path: 'payload.questions' }],
        },
      ],
    });
    expect(served.questions.size()).toBe(0);
  });

  it('accepts a recommended label that is one of the options', async () => {
    const message = question();
    const [first] = message.payload.questions;
    if (first === undefined) throw new Error('The fixture asks a question');
    first.recommended = 'On disk';

    const response = await served.deliverAsBench([message]);

    expect(response.body).toMatchObject({ results: [{ outcome: 'created' }] });
  });
});

describe('POST /api/agents/:reporterName/mailbox malformed messages', () => {
  it.each([
    ['an id that is not a UUID', () => ({ ...question(), id: 'not-a-uuid' })],
    [
      'a message without its questions',
      () => ({
        ...question(),
        payload: {
          sessionId: session,
          harness: 'claude-code',
          context: 'No questions here.',
          blocking: true,
        },
      }),
    ],
    ['a value that is not an envelope', () => 'just text'],
    ['an envelope without a kind', () => ({ id: question().id })],
  ])('answers %s as invalid without storing anything', async (_label, bad) => {
    const response = await served.deliverAsBench([bad()]);

    expect(response.body).toMatchObject({
      results: [{ outcome: 'invalid', reason: 'malformed' }],
    });
    expect(served.questions.size()).toBe(0);
  });
});

describe('POST /api/agents/:reporterName/mailbox idempotency', () => {
  it('answers a question delivered again as a duplicate, stores it once and announces it once', async () => {
    const message = question();

    const first = await served.deliverAsBench([message]);
    const again = await served.deliverAsBench([message]);

    expect(first.body).toEqual({
      results: [{ outcome: 'created', questionId: message.id }],
    });
    expect(again.body).toEqual({
      results: [{ outcome: 'duplicate', questionId: message.id }],
    });
    expect(served.questions.size()).toBe(1);
    expect(served.openedEvents()).toHaveLength(1);
  });

  it('answers a question id another key already stored as invalid, and changes nothing of the first', async () => {
    const message = question();
    await served.deliverAsBench([message]);

    const response = await served.deliver({
      reporterName: 'other-laptop',
      authorization: graceKey,
      messages: [message],
    });

    expect(response.body).toEqual({
      results: [{ outcome: 'invalid', reason: 'id-in-use', issues: [] }],
    });
    expect(served.questions.size()).toBe(1);
    expect(served.openedEvents()).toHaveLength(1);
  });
});

describe('GET /api/agents/:reporterName/mailbox/answers order, scoping and limit', () => {
  it('returns the oldest answers first', async () => {
    const ids: string[] = [];
    for (let count = 0; count < 3; count += 1) {
      ids.push(
        await handoff.answered({
          reporterName: 'seth-laptop',
          authorization: adaKey,
          userId: adaId,
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 5));
    }

    const response = await handoff.fetch({
      reporterName: 'seth-laptop',
      authorization: adaKey,
    });

    expect(AnswerHandoffRequests.questionIdsOf(response)).toEqual(ids);
  });

  it('never returns another key’s answers, even for the same reporter name', async () => {
    const adas = await handoff.answered({
      reporterName: 'seth-laptop',
      authorization: adaKey,
      userId: adaId,
    });
    const graces = await handoff.answered({
      reporterName: 'seth-laptop',
      authorization: graceKey,
      userId: graceId,
    });

    const forAda = await handoff.fetch({
      reporterName: 'seth-laptop',
      authorization: adaKey,
    });
    const forGrace = await handoff.fetch({
      reporterName: 'seth-laptop',
      authorization: graceKey,
    });

    expect(AnswerHandoffRequests.questionIdsOf(forAda)).toEqual([adas]);
    expect(AnswerHandoffRequests.questionIdsOf(forGrace)).toEqual([graces]);
  });

  it('returns no more than 100 answers', async () => {
    for (let count = 0; count < 101; count += 1) {
      await handoff.answered({
        reporterName: 'seth-laptop',
        authorization: adaKey,
        userId: adaId,
      });
    }

    const response = await handoff.fetch({
      reporterName: 'seth-laptop',
      authorization: adaKey,
    });

    expect(response.body['answers']).toHaveLength(100);
  });
});

describe('POST /api/agents/:reporterName/mailbox/answers/ack delivery', () => {
  it('delivers acknowledged answers, which are not fetched again', async () => {
    const kept = await handoff.answered({
      reporterName: 'seth-laptop',
      authorization: adaKey,
      userId: adaId,
    });
    const acknowledged = await handoff.answered({
      reporterName: 'seth-laptop',
      authorization: adaKey,
      userId: adaId,
    });

    const ack = await handoff.acknowledge({
      reporterName: 'seth-laptop',
      authorization: adaKey,
      body: { questionIds: [acknowledged] },
    });
    const fetched = await handoff.fetch({
      reporterName: 'seth-laptop',
      authorization: adaKey,
    });

    expect(ack).toEqual({
      statusCode: 200,
      body: { delivered: [acknowledged], ignoredIds: [] },
    });
    expect(AnswerHandoffRequests.questionIdsOf(fetched)).toEqual([kept]);
    expect(await served.questions.find(acknowledged)).toMatchObject({
      status: 'delivered',
    });
  });
});

describe('POST /api/agents/:reporterName/mailbox/answers/ack ignored ids', () => {
  it('ignores an id acknowledged twice, unknown, or another key’s', async () => {
    const mine = await handoff.answered({
      reporterName: 'seth-laptop',
      authorization: adaKey,
      userId: adaId,
    });
    const graces = await handoff.answered({
      reporterName: 'seth-laptop',
      authorization: graceKey,
      userId: graceId,
    });
    const unknown = randomUUID();
    await handoff.acknowledge({
      reporterName: 'seth-laptop',
      authorization: adaKey,
      body: { questionIds: [mine] },
    });

    const ack = await handoff.acknowledge({
      reporterName: 'seth-laptop',
      authorization: adaKey,
      body: { questionIds: [mine, graces, unknown] },
    });

    expect(ack.body).toEqual({
      delivered: [],
      ignoredIds: [mine, graces, unknown],
    });
    expect(await served.questions.find(graces)).toMatchObject({
      status: 'answered',
    });
  });

  it('ignores an open question', async () => {
    const message = question();
    await served.deliver({
      reporterName: 'seth-laptop',
      authorization: adaKey,
      messages: [message],
    });

    const ack = await handoff.acknowledge({
      reporterName: 'seth-laptop',
      authorization: adaKey,
      body: { questionIds: [message.id] },
    });

    expect(ack.body).toEqual({ delivered: [], ignoredIds: [message.id] });
  });
});
