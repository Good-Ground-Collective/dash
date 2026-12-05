import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  agent,
  bench,
  otherBench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import type { NewServiceAccount } from '#src/auth/contracts/service-account.ts';
import { AnswerHandoffRequests } from '#src/questions/__tests__/support/answer-handoff-requests.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';

const question = AgentQuestionFixtures.message;

let served: QuestionsHarness;
let handoff: AnswerHandoffRequests;
let adaKey: string;
let graceKey: string;
let adaId: string;
let graceId: string;

beforeEach(async () => {
  served = await QuestionsHarness.start();
  handoff = new AnswerHandoffRequests({ served });
  adaKey = await served.authorizationFor(bench);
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

describe('GET /api/agents/:reporterName/mailbox/answers access', () => {
  it('refuses a request without a key', async () => {
    const response = await handoff.fetch({ reporterName: 'seth-laptop' });

    expect(response.statusCode).toBe(401);
  });

  it('refuses a key without the heartbeat:write scope', async () => {
    const readOnly: NewServiceAccount = {
      kind: 'bench',
      name: 'Telemetry Mac',
      benchId: 'telemetry-mac',
      description: 'Reports usage only',
      scopes: ['telemetry:write'],
    };

    const response = await handoff.fetch({
      reporterName: 'seth-laptop',
      authorization: await served.authorizationFor(readOnly),
    });

    expect(response.statusCode).toBe(403);
  });

  it('refuses an agent key fetching as another name', async () => {
    const response = await handoff.fetch({
      reporterName: 'someone-else',
      authorization: await served.authorizationFor(agent),
    });

    expect(response).toMatchObject({
      statusCode: 403,
      body: { code: 'AGENT_MISMATCH' },
    });
  });

  it('lets an agent key fetch as its own name', async () => {
    const response = await handoff.fetch({
      reporterName: 'ci-reviewer',
      authorization: await served.authorizationFor(agent),
    });

    expect(response).toMatchObject({ statusCode: 200, body: { answers: [] } });
  });
});

describe('GET /api/agents/:reporterName/mailbox/answers fetching', () => {
  it('answers an empty list when nothing is answered', async () => {
    const response = await handoff.fetch({
      reporterName: 'seth-laptop',
      authorization: adaKey,
    });

    expect(response).toEqual({ statusCode: 200, body: { answers: [] } });
  });

  it('returns the agent.answer of an answered question, and not an open one', async () => {
    const answeredId = await handoff.answered({
      reporterName: 'seth-laptop',
      authorization: adaKey,
      userId: adaId,
    });
    await served.deliver({
      reporterName: 'seth-laptop',
      authorization: adaKey,
      messages: [question()],
    });

    const response = await handoff.fetch({
      reporterName: 'seth-laptop',
      authorization: adaKey,
    });

    expect(response.body).toMatchObject({
      answers: [
        {
          kind: 'agent.answer',
          payload: {
            questionId: answeredId,
            outcome: 'answered',
            answeredIn: 'dash',
          },
        },
      ],
    });
    expect(response.body['answers']).toHaveLength(1);
  });

  it('returns an answer again until it is acknowledged', async () => {
    await handoff.answered({
      reporterName: 'seth-laptop',
      authorization: adaKey,
      userId: adaId,
    });

    const first = await handoff.fetch({
      reporterName: 'seth-laptop',
      authorization: adaKey,
    });
    const second = await handoff.fetch({
      reporterName: 'seth-laptop',
      authorization: adaKey,
    });

    expect(first.body['answers']).toHaveLength(1);
    expect(second.body).toEqual(first.body);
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

describe('POST /api/agents/:reporterName/mailbox/answers/ack', () => {
  it('refuses a request without a key', async () => {
    const response = await handoff.acknowledge({
      reporterName: 'seth-laptop',
      body: { questionIds: [randomUUID()] },
    });

    expect(response.statusCode).toBe(401);
  });

  it('refuses an agent key acknowledging as another name', async () => {
    const response = await handoff.acknowledge({
      reporterName: 'someone-else',
      authorization: await served.authorizationFor(agent),
      body: { questionIds: [randomUUID()] },
    });

    expect(response).toMatchObject({
      statusCode: 403,
      body: { code: 'AGENT_MISMATCH' },
    });
  });

  it.each([
    ['no ids', { questionIds: [] }],
    ['an id that is not a uuid', { questionIds: ['nope'] }],
    [
      'more than 100 ids',
      { questionIds: Array.from({ length: 101 }, () => randomUUID()) },
    ],
  ])('refuses a body of %s', async (_label, body) => {
    const response = await handoff.acknowledge({
      reporterName: 'seth-laptop',
      authorization: adaKey,
      body,
    });

    expect(response.statusCode).toBe(400);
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
