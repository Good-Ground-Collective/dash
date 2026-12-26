import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  bench,
  sessionId,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { AgentsHarness } from '#src/agents/__tests__/support/agents-harness.ts';

let served: AgentsHarness;

const question = { text: 'Which database?' };

beforeEach(async () => {
  served = await AgentsHarness.start();
  await served.useBenchKey(bench);
});

afterEach(async () => {
  await served.stop();
});

describe('Needs you dismissal', () => {
  it('clears the lost agent’s item for good and tells the owner’s live feed', async () => {
    await served.heartbeat({ seq: 1 });
    const id = await served.loseSession({ sessionId });

    const response = await served.dismissNeedsYou({ id });

    expect(response).toMatchObject({
      statusCode: 200,
      body: { id, kind: 'stopped_responding' },
    });
    expect(response.body['resolvedAt']).toEqual(expect.any(String));
    expect(await served.openNeedsYou()).toEqual([]);
    expect(served.publishedNeedsYouTypes()).toEqual(['needs-you.resolved']);
  });

  it('answers a second dismissal as the item already is, without a second event', async () => {
    await served.heartbeat({ seq: 1 });
    const id = await served.loseSession({ sessionId });
    await served.dismissNeedsYou({ id });

    const again = await served.dismissNeedsYou({ id });

    expect(again).toMatchObject({ statusCode: 200, body: { id } });
    expect(served.publishedNeedsYouTypes()).toEqual(['needs-you.resolved']);
  });

  it('opens a fresh item when the session is lost again after it sent heartbeats', async () => {
    await served.heartbeat({ seq: 1 });
    const first = await served.loseSession({ sessionId });
    await served.dismissNeedsYou({ id: first });

    await served.heartbeat({ seq: 2 });
    const second = await served.loseSession({ sessionId });

    expect(second).not.toBe(first);
    expect(await served.openNeedsYou()).toMatchObject([
      { id: second, kind: 'stopped_responding', resolvedAt: null },
    ]);
  });

  it('keeps a dismissed loss dismissed while the session stays silent', async () => {
    await served.heartbeat({ seq: 1 });
    const id = await served.loseSession({ sessionId });
    await served.dismissNeedsYou({ id });

    expect(await served.openNeedsYou()).toEqual([]);
    expect(served.needsYouItems.items).toMatchObject([
      { id, resolvedAt: expect.any(String) },
    ]);
  });
});

describe('Needs you dismissal of a request the agent waits on', () => {
  it('clears it for the owner, leaves it open for the agent, and answers nothing', async () => {
    await served.heartbeat({ seq: 1, status: 'question', question });
    const [item] = await served.openNeedsYou();

    const response = await served.dismissNeedsYou({ id: item?.id ?? '' });

    expect(response).toMatchObject({
      statusCode: 200,
      body: { id: item?.id, kind: 'needs_input', resolvedAt: null },
    });
    expect(await served.openNeedsYou()).toEqual([]);
    expect(served.needsYouItems.items).toMatchObject([
      { id: item?.id, resolvedAt: null },
    ]);
    expect(served.publishedNeedsYouTypes()).toEqual([
      'needs-you.opened',
      'needs-you.resolved',
    ]);
  });

  it('keeps it cleared when a heartbeat repeats the same request', async () => {
    await served.heartbeat({ seq: 1, status: 'question', question });
    const [item] = await served.openNeedsYou();
    await served.dismissNeedsYou({ id: item?.id ?? '' });

    await served.heartbeat({ seq: 2, status: 'question', question });

    expect(await served.openNeedsYou()).toEqual([]);
    expect(served.needsYouItems.items).toHaveLength(1);
  });

  it('lists a new request from the same session once the first has ended', async () => {
    await served.heartbeat({ seq: 1, status: 'question', question });
    const [first] = await served.openNeedsYou();
    await served.dismissNeedsYou({ id: first?.id ?? '' });
    await served.heartbeat({ seq: 2, status: 'working' });

    await served.heartbeat({ seq: 3, status: 'question', question });

    expect(await served.openNeedsYou()).toMatchObject([
      { kind: 'needs_input', resolvedAt: null },
    ]);
    expect((await served.openNeedsYou())[0]?.id).not.toBe(first?.id);
  });
});

describe('Needs you dismissal of a request with an open mailbox question', () => {
  it('refuses it, records nothing, publishes nothing, and keeps it listed', async () => {
    await served.heartbeat({ seq: 1, status: 'question', question });
    const [item] = await served.openNeedsYou();
    if (item?.kind !== 'needs_input') throw new Error('Missing request');
    await served.questions.record(
      AgentQuestionFixtures.recording({
        principalId: item.reportedBy,
        sessionId,
        needsYouItemId: item.id,
      }),
    );

    const response = await served.dismissNeedsYou({ id: item?.id ?? '' });

    expect(response).toMatchObject({
      statusCode: 409,
      body: { code: 'NEEDS_YOU_ITEM_ASKED' },
    });
    expect(await served.openNeedsYou()).toMatchObject([{ id: item?.id }]);
    expect(served.needsYouItems.dismissals.count).toBe(0);
    expect(served.publishedNeedsYouTypes()).toEqual(['needs-you.opened']);
  });
});

describe('Needs you dismissal followed by a different request', () => {
  it('lists a different request that follows with no heartbeat between', async () => {
    await served.heartbeat({ seq: 1, status: 'question', question });
    const [first] = await served.openNeedsYou();
    await served.dismissNeedsYou({ id: first?.id ?? '' });

    await served.heartbeat({
      seq: 2,
      status: 'question',
      question: { text: 'Which cache?' },
    });

    expect(await served.openNeedsYou()).toMatchObject([
      { question: { text: 'Which cache?' }, resolvedAt: null },
    ]);
  });

  it('lists a different request of a subagent beside its dismissed one', async () => {
    await served.heartbeat({ seq: 1 });
    await served.heartbeat({
      seq: 2,
      agentId: 'plan-1',
      status: 'question',
      question,
    });
    const [first] = await served.openNeedsYou();
    await served.dismissNeedsYou({ id: first?.id ?? '' });

    await served.heartbeat({
      seq: 3,
      agentId: 'plan-1',
      status: 'question',
      question: { text: 'Which cache?' },
    });

    expect(await served.openNeedsYou()).toMatchObject([
      { agentId: 'plan-1', question: { text: 'Which cache?' } },
    ]);
  });
});

describe('Needs you dismissal repeated', () => {
  it('answers a second dismissal as the item is, without a second event', async () => {
    await served.heartbeat({ seq: 1, status: 'question', question });
    const [item] = await served.openNeedsYou();
    await served.dismissNeedsYou({ id: item?.id ?? '' });

    const again = await served.dismissNeedsYou({ id: item?.id ?? '' });

    expect(again).toMatchObject({ statusCode: 200, body: { id: item?.id } });
    expect(served.publishedNeedsYouTypes()).toEqual([
      'needs-you.opened',
      'needs-you.resolved',
    ]);
  });
});

describe('Needs you dismissal by someone else, or of another kind', () => {
  it('lets a colleague dismiss the lost agent’s item, and tells the owner and them', async () => {
    await served.heartbeat({ seq: 1 });
    const id = await served.loseSession({ sessionId });
    const grace = await served.accounts.signIn({ email: 'grace@example.com' });

    const response = await served.dismissNeedsYou({
      id,
      headers: { cookie: grace },
    });

    expect(response).toMatchObject({ statusCode: 200, body: { id } });
    expect(await served.openNeedsYou()).toEqual([]);
    expect(served.publishedNeedsYouTypes()).toEqual([
      'needs-you.resolved',
      'needs-you.resolved',
    ]);
  });

  it('opens the next, different request after a colleague dismissed one', async () => {
    await served.heartbeat({ seq: 1, status: 'question', question });
    const [first] = await served.openNeedsYou();
    const grace = await served.accounts.signIn({ email: 'grace@example.com' });
    await served.dismissNeedsYou({
      id: first?.id ?? '',
      headers: { cookie: grace },
    });
    const cleared = await served.openNeedsYou();

    await served.heartbeat({
      seq: 2,
      status: 'question',
      question: { text: 'Which cache?' },
    });

    expect(cleared).toEqual([]);
    expect(await served.openNeedsYou()).toMatchObject([
      { question: { text: 'Which cache?' }, resolvedAt: null },
    ]);
  });

  it('answers 401 without a session', async () => {
    await served.heartbeat({ seq: 1 });
    const id = await served.loseSession({ sessionId });

    const response = await served.dismissNeedsYou({ id, headers: {} });

    expect(response).toMatchObject({
      statusCode: 401,
      body: { code: 'SIGN_IN_REQUIRED' },
    });
  });

  it('answers 404 for an item that does not exist', async () => {
    const response = await served.dismissNeedsYou({
      id: crypto.randomUUID(),
    });

    expect(response).toMatchObject({
      statusCode: 404,
      body: { code: 'NEEDS_YOU_ITEM_NOT_FOUND' },
    });
  });
});

describe('Needs you dismissal of an artifact to look at card', () => {
  const artifactId = '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c00a1';

  async function openCard(): Promise<string> {
    const owner = served.accounts.personIdOf({ email: 'ada@example.com' });
    const card = await served.needsYouItems.cards.raise({
      artifactId,
      userId: owner,
    });
    return card?.item.id ?? '';
  }

  it('closes the card for its person, answers it as a JSON body and tells their live feed', async () => {
    const id = await openCard();
    expect(await served.openNeedsYou()).toMatchObject([{ id }]);

    const response = await served.dismissNeedsYou({ id });

    expect(response).toMatchObject({ statusCode: 200 });
    expect(response.body).toEqual({
      id,
      kind: 'artifact_to_look_at',
      artifactId,
      title: 'Untitled artifact',
      thumbnailUrl: null,
      agentName: '',
      openedAt: expect.any(String),
      resolvedAt: expect.any(String),
    });
    expect(await served.openNeedsYou()).toEqual([]);
    expect(served.publishedNeedsYouTypes()).toEqual(['needs-you.resolved']);
  });

  it('answers a second dismissal as the card already is, without a second event', async () => {
    const id = await openCard();
    await served.dismissNeedsYou({ id });

    const again = await served.dismissNeedsYou({ id });

    expect(again).toMatchObject({ statusCode: 200, body: { id } });
    expect(served.publishedNeedsYouTypes()).toEqual(['needs-you.resolved']);
  });

  it('is not found for anyone but the person it is for, and stays open', async () => {
    const id = await openCard();
    const grace = await served.accounts.signIn({ email: 'grace@example.com' });

    const response = await served.dismissNeedsYou({
      id,
      headers: { cookie: grace },
    });

    expect(response).toMatchObject({
      statusCode: 404,
      body: { code: 'NEEDS_YOU_ITEM_NOT_FOUND' },
    });
    expect(await served.openNeedsYou()).toMatchObject([{ id }]);
  });
});
