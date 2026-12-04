import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  bench,
  otherBench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';

let served: QuestionsHarness;

beforeEach(async () => {
  served = await QuestionsHarness.start();
  await served.useBenchKey(bench);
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

  it('accepts agent.answer as a known kind and answers it as not yet supported', async () => {
    const answer = AgentQuestionFixtures.answerMessage(question().id);

    const response = await served.deliverAsBench([answer]);

    expect(response.body).toEqual({
      results: [
        { outcome: 'invalid', reason: 'not-yet-supported', issues: [] },
      ],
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
      authorization: await served.authorizationFor(otherBench),
      messages: [message],
    });

    expect(response.body).toEqual({
      results: [{ outcome: 'invalid', reason: 'id-in-use', issues: [] }],
    });
    expect(served.questions.size()).toBe(1);
    expect(served.openedEvents()).toHaveLength(1);
  });
});
