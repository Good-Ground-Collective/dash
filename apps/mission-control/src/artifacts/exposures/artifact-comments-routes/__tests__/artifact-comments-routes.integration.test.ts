import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ArtifactCommentsHarness } from '#src/artifacts/exposures/artifact-comments-routes/__tests__/support/artifact-comments-harness.ts';

let served: ArtifactCommentsHarness;

beforeEach(async () => {
  served = await ArtifactCommentsHarness.start();
});

afterEach(async () => {
  await served.stop();
});

describe('artifact comments who may call', () => {
  it('answers 401 without a session and to a service principal holding one', async () => {
    const created = await served.accounts.createAccount({
      cookie: served.cookie,
      account: {
        kind: 'agent',
        name: 'Rook',
        agentName: 'rook',
        description: 'Reviews pull requests',
        scopes: ['heartbeat:write'],
      },
    });
    const forged = await served.accounts.forgeSession({
      userId: created.serviceAccount.id,
    });
    const path = served.commentsPath(served.artifactId);
    const payload = { version: 1, body: 'Hello' };

    const responses = await Promise.all([
      served.send({ method: 'POST', path, payload, headers: { cookie: '' } }),
      served.send({ method: 'GET', path, headers: { cookie: '' } }),
      served.send({
        method: 'POST',
        path,
        payload,
        headers: { cookie: forged },
      }),
    ]);

    expect(responses.map(({ statusCode }) => statusCode)).toEqual([
      401, 401, 401,
    ]);
    expect(await served.commentCount()).toBe(0);
  });

  it('keeps one workspace’s comments out of reach of another', async () => {
    await served.postComment('Private');

    const intruder = await served.send({
      method: 'GET',
      path: served.commentsPath(served.artifactId),
      headers: { cookie: served.otherCookie },
    });

    expect(intruder.statusCode).toBe(404);
  });
});

describe('artifact comments browser writes', () => {
  it('answers 415 to a body that is not JSON', async () => {
    const response = await served.send({
      method: 'POST',
      path: served.commentsPath(served.artifactId),
      payload: { version: 1, body: 'Hello' },
      headers: { 'content-type': 'text/plain' },
    });

    expect(response.statusCode).toBe(415);
    expect(await served.commentCount()).toBe(0);
  });

  it.each([
    ['another origin', { origin: 'https://evil.example' }],
    ['no origin', { origin: undefined }],
  ])('answers 403 to a post from %s', async (_, headers) => {
    const response = await served.send({
      method: 'POST',
      path: served.commentsPath(served.artifactId),
      payload: { version: 1, body: 'Hello' },
      headers,
    });

    expect(response.statusCode).toBe(403);
    expect(await served.commentCount()).toBe(0);
  });

  it('answers 403 to a resolve from another origin and leaves the comment open', async () => {
    const id = await served.postComment('Hello');

    const response = await served.send({
      method: 'POST',
      path: `${served.commentsPath(served.artifactId)}/${id}/resolve`,
      payload: {},
      headers: { origin: 'https://evil.example' },
    });

    expect(response.statusCode).toBe(403);
    expect(served.eventsOf('artifact.comments-changed')).toHaveLength(1);
  });
});
