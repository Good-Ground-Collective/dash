import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  bench,
  sessionId,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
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

describe('Needs you dismissal by someone else, or of another kind', () => {
  it('refuses a person who does not own the agent, and leaves the item open', async () => {
    await served.heartbeat({ seq: 1 });
    const id = await served.loseSession({ sessionId });
    const grace = await served.accounts.signIn({ email: 'grace@example.com' });

    const response = await served.dismissNeedsYou({
      id,
      headers: { cookie: grace },
    });

    expect(response).toMatchObject({
      statusCode: 403,
      body: { code: 'NEEDS_YOU_ITEM_NOT_YOURS' },
    });
    expect(await served.openNeedsYou()).toMatchObject([{ id }]);
    expect(served.publishedNeedsYouTypes()).toEqual([]);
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

  it('refuses an agent that is waiting on an answer', async () => {
    await served.heartbeat({ seq: 1, status: 'question', question });
    const [item] = await served.openNeedsYou();

    const response = await served.dismissNeedsYou({ id: item?.id ?? '' });

    expect(response).toMatchObject({
      statusCode: 409,
      body: { code: 'NEEDS_YOU_ITEM_NOT_DISMISSABLE' },
    });
    expect(await served.openNeedsYou()).toHaveLength(1);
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
