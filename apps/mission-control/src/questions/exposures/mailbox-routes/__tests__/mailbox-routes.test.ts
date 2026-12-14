import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  agent,
  bench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import type { NewServiceAccount } from '#src/auth/contracts/service-account.ts';
import { maxMailboxEnvelopeBytes } from '#src/questions/definitions/mailbox-envelope-size/mailbox-envelope-size.ts';
import { mailboxBatchBodyLimitBytes } from '#src/questions/exposures/mailbox-routes/mailbox-routes.ts';
import { AnswerHandoffRequests } from '#src/questions/__tests__/support/answer-handoff-requests.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';

let served: QuestionsHarness;
let handoff: AnswerHandoffRequests;
let adaKey: string;
let adaId: string;

beforeEach(async () => {
  served = await QuestionsHarness.start();
  await served.useBenchKey(bench);
  handoff = new AnswerHandoffRequests({ served });
  adaKey = served.benchKey();
  adaId = served.accounts.personIdOf({ email: 'ada@example.com' });
});

afterEach(async () => {
  await served.stop();
});

const question = AgentQuestionFixtures.message;

describe('POST /api/agents/:reporterName/mailbox access', () => {
  it('refuses a request without a key', async () => {
    const response = await served.mailbox({
      reporterName: 'seth-laptop',
      body: { messages: [question()] },
    });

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

    const response = await served.deliver({
      reporterName: 'seth-laptop',
      authorization: await served.authorizationFor(readOnly),
      messages: [question()],
    });

    expect(response.statusCode).toBe(403);
    expect(served.questions.size()).toBe(0);
  });
});

describe('POST /api/agents/:reporterName/mailbox size limit', () => {
  it('answers 413 to a body over the batch limit and still takes an envelope alone', async () => {
    const oversized = {
      kind: 'example.ping',
      pad: 'x'.repeat(mailboxBatchBodyLimitBytes),
    };

    const refused = await served.deliverAsBench([question(), oversized]);
    const alone = await served.deliverAsBench([question()]);

    expect(refused.statusCode).toBe(413);
    expect(alone.statusCode).toBe(200);
  });

  it('answers an envelope over the per-envelope cap as too-large without storing it and still takes its neighbours', async () => {
    const first = question();
    const padded = { ...question(), pad: 'x'.repeat(maxMailboxEnvelopeBytes) };
    const last = question();

    const response = await served.deliverAsBench([first, padded, last]);

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      results: [
        { outcome: 'created', questionId: first.id },
        { outcome: 'invalid', reason: 'too-large' },
        { outcome: 'created', questionId: last.id },
      ],
    });
    expect(served.questions.size()).toBe(2);
  });
});

describe('POST /api/agents/:reporterName/mailbox permission asks', () => {
  it('stores a permission ask and puts it on the Needs you item with its command verbatim', async () => {
    const ask = AgentQuestionFixtures.permissionMessage();

    const response = await served.deliverAsBench([ask]);

    expect(response.body).toEqual({
      results: [{ outcome: 'created', questionId: ask.id }],
    });
    expect(await served.openNeedsYou()).toMatchObject([
      {
        asks: [
          {
            questionId: ask.id,
            permission: {
              tool: 'Bash',
              command: 'pnpm test\n  --filter web',
              cwd: '/work/dash',
              reason: 'Not on the allow list.',
            },
          },
        ],
      },
    ]);
  });

  it('refuses an ask without the two options and stores nothing', async () => {
    const response = await served.deliverAsBench([
      AgentQuestionFixtures.permissionMessage({
        options: [{ label: 'Allow once' }, { label: 'Always allow' }],
      }),
    ]);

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
});

describe('POST /api/agents/:reporterName/mailbox reporters', () => {
  it('refuses an agent key delivering as another name', async () => {
    const response = await served.deliver({
      reporterName: 'someone-else',
      authorization: await served.authorizationFor(agent),
      messages: [question()],
    });

    expect(response).toMatchObject({
      statusCode: 403,
      body: { code: 'AGENT_MISMATCH' },
    });
    expect(served.questions.size()).toBe(0);
  });

  it('lets an agent key deliver as its own name', async () => {
    const response = await served.deliver({
      reporterName: 'ci-reviewer',
      authorization: await served.authorizationFor(agent),
      messages: [question()],
    });

    expect(response).toMatchObject({
      statusCode: 200,
      body: { results: [{ outcome: 'created' }] },
    });
  });

  it('lets a bench key deliver as any name', async () => {
    const response = await served.deliverAsBench(
      [question()],
      'any-name-at-all',
    );

    expect(response.statusCode).toBe(200);
  });

  it.each([
    ['no messages', []],
    ['more than 100 messages', Array.from({ length: 101 }, () => question())],
  ])('refuses a batch of %s', async (_label, messages) => {
    const response = await served.deliverAsBench(messages);

    expect(response.statusCode).toBe(400);
  });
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
