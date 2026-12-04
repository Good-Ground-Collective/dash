import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  agent,
  bench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import type { NewServiceAccount } from '#src/auth/contracts/service-account.ts';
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
