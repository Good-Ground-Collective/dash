import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  agent,
  bench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import type { NewServiceAccount } from '#src/auth/contracts/service-account.ts';
import { AnswerHandoffRequests } from '#src/questions/__tests__/support/answer-handoff-requests.ts';
import { InboxRequests } from '#src/questions/__tests__/support/inbox/inbox-requests.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';

let served: QuestionsHarness;
let inbox: InboxRequests;
let handoff: AnswerHandoffRequests;

beforeEach(async () => {
  served = await QuestionsHarness.start();
  await served.useBenchKey(bench);
  inbox = new InboxRequests({ served });
  handoff = new AnswerHandoffRequests({ served });
});

afterEach(async () => {
  await served.stop();
});

const readOnly: NewServiceAccount = {
  kind: 'bench',
  name: 'Telemetry Mac',
  benchId: 'telemetry-mac',
  description: 'Reports usage only',
  scopes: ['telemetry:write'],
};

describe('GET /api/agents/:reporterName/inbox access', () => {
  it('refuses a request without a key', async () => {
    const response = await inbox.fetch({});

    expect(response.statusCode).toBe(401);
  });

  it('refuses a key without the heartbeat:write scope', async () => {
    const response = await inbox.fetch({
      authorization: await served.authorizationFor(readOnly),
    });

    expect(response.statusCode).toBe(403);
  });

  it('refuses an agent key fetching as another name', async () => {
    const response = await inbox.fetch({
      reporterName: 'someone-else',
      authorization: await served.authorizationFor(agent),
    });

    expect(response).toMatchObject({
      statusCode: 403,
      body: { code: 'AGENT_MISMATCH' },
    });
  });

  it('lets an agent key fetch as its own name, and a bench key as any name', async () => {
    const own = await inbox.fetch({
      reporterName: 'ci-reviewer',
      authorization: await served.authorizationFor(agent),
    });
    const any = await inbox.fetch({
      reporterName: 'any-name-at-all',
      authorization: served.benchKey(),
    });

    expect(own).toEqual({ statusCode: 200, body: { items: [] } });
    expect(any).toEqual({ statusCode: 200, body: { items: [] } });
  });
});

describe('POST /api/agents/:reporterName/inbox/ack access', () => {
  it('refuses a request without a key', async () => {
    const response = await inbox.acknowledge({ body: { ids: [randomUUID()] } });

    expect(response.statusCode).toBe(401);
  });

  it('refuses a key without the heartbeat:write scope', async () => {
    const response = await inbox.acknowledge({
      authorization: await served.authorizationFor(readOnly),
      body: { ids: [randomUUID()] },
    });

    expect(response.statusCode).toBe(403);
  });

  it('refuses an agent key acknowledging as another name', async () => {
    const response = await inbox.acknowledge({
      reporterName: 'someone-else',
      authorization: await served.authorizationFor(agent),
      body: { ids: [randomUUID()] },
    });

    expect(response).toMatchObject({
      statusCode: 403,
      body: { code: 'AGENT_MISMATCH' },
    });
  });

  it.each([
    ['no ids', { ids: [] }],
    ['an id that is not a uuid', { ids: ['nope'] }],
    [
      'more than 100 ids',
      { ids: Array.from({ length: 101 }, () => randomUUID()) },
    ],
  ])('refuses a body of %s', async (_label, body) => {
    const response = await inbox.acknowledge({
      authorization: served.benchKey(),
      body,
    });

    expect(response.statusCode).toBe(400);
  });
});

describe('the answer-only mailbox routes beside the inbox', () => {
  it('serves an answer on both routes until either acknowledges it', async () => {
    const questionId = await handoff.answered({
      reporterName: 'seth-laptop',
      authorization: served.benchKey(),
      userId: served.ownerId(),
    });

    const old = await handoff.fetch({
      reporterName: 'seth-laptop',
      authorization: served.benchKey(),
    });
    const fed = await inbox.items();
    await handoff.acknowledge({
      reporterName: 'seth-laptop',
      authorization: served.benchKey(),
      body: { questionIds: [questionId] },
    });

    expect(AnswerHandoffRequests.questionIdsOf(old)).toEqual([questionId]);
    expect(fed.map(({ envelope }) => envelope.kind)).toEqual(['agent.answer']);
    expect(await inbox.items()).toEqual([]);
  });
});
