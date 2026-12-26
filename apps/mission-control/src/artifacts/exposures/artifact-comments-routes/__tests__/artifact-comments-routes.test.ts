import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ArtifactCommentsHarness } from '#src/artifacts/exposures/artifact-comments-routes/__tests__/support/artifact-comments-harness.ts';

let served: ArtifactCommentsHarness;

const anchor = {
  selector: 'main > button.primary',
  textSnippet: 'Sign in',
  box: { x: 10, y: 20, width: 120, height: 40 },
  viewportWidth: 390,
};

const textAnchor = {
  quote: 'Entries are evicted when the cache is full.',
  prefix: 'Eviction ',
  suffix: ' The cache holds',
  sourceLines: { start: 42, end: 43 },
};

beforeEach(async () => {
  served = await ArtifactCommentsHarness.start();
});

afterEach(async () => {
  await served.stop();
});

describe('POST /api/artifacts/:artifactId/comments storing', () => {
  it('stores a pinned comment and answers it with its number and author', async () => {
    const response = await served.send({
      method: 'POST',
      path: served.commentsPath(served.artifactId),
      payload: { version: 1, variantKey: 'a', body: 'Too small', anchor },
    });

    expect(response).toMatchObject({
      statusCode: 201,
      body: {
        artifactId: served.artifactId,
        version: 1,
        variantKey: 'a',
        authorName: 'Ada',
        body: 'Too small',
        anchor,
        number: 1,
        status: 'open',
        addressedInVersion: null,
      },
    });
  });

  it('numbers the next comment 2 and takes a general comment with no anchor', async () => {
    await served.postComment('First');

    const second = await served.send({
      method: 'POST',
      path: served.commentsPath(served.artifactId),
      payload: { version: 1, body: 'Second' },
    });

    expect(second).toMatchObject({
      statusCode: 201,
      body: { number: 2, anchor: null, variantKey: null },
    });
  });

  it('tells the workspace once that the comments changed', async () => {
    await served.postComment('Too small');

    expect(served.eventsOf('artifact.comments-changed')).toEqual([
      {
        type: 'artifact.comments-changed',
        audience: { kind: 'workspace', workspaceId: foundingWorkspaceId },
        data: { artifactId: served.artifactId },
      },
    ]);
  });

  it("answers 404 for another workspace's artifact and for one that does not exist, telling no one", async () => {
    const theirs = await served.send({
      method: 'POST',
      path: served.commentsPath(served.graceArtifactId),
      payload: { version: 1, body: 'Hello' },
    });
    const missing = await served.send({
      method: 'POST',
      path: served.commentsPath(crypto.randomUUID()),
      payload: { version: 1, body: 'Hello' },
    });

    expect([theirs.statusCode, missing.statusCode]).toEqual([404, 404]);
    expect(served.eventsOf('artifact.comments-changed')).toEqual([]);
  });
});

describe('POST /api/artifacts/:artifactId/comments validation', () => {
  it.each([
    ['an empty body', { version: 1, body: '' }],
    ['a body over 4000 characters', { version: 1, body: 'x'.repeat(4001) }],
    ['version 0', { version: 0, body: 'Hello' }],
    ['version 1000', { version: 1000, body: 'Hello' }],
    ['no body', { version: 1 }],
    [
      'a viewport narrower than 200 pixels',
      { version: 1, body: 'Hello', anchor: { ...anchor, viewportWidth: 100 } },
    ],
    [
      'an anchor with no selector',
      {
        version: 1,
        body: 'Hello',
        anchor: { ...anchor, selector: undefined },
      },
    ],
    [
      'a snippet over 500 characters',
      {
        version: 1,
        body: 'Hello',
        anchor: { ...anchor, textSnippet: 'x'.repeat(501) },
      },
    ],
  ])('answers 400 for %s and stores nothing', async (_, payload) => {
    const response = await served.send({
      method: 'POST',
      path: served.commentsPath(served.artifactId),
      payload,
    });

    expect(response.statusCode).toBe(400);
    expect(await served.commentCount()).toBe(0);
  });

  it('accepts a body of exactly 4000 characters on version 999', async () => {
    const response = await served.send({
      method: 'POST',
      path: served.commentsPath(served.artifactId),
      payload: { version: 999, body: 'x'.repeat(4000) },
    });

    expect(response.statusCode).toBe(201);
  });
});

describe('POST /api/artifacts/:artifactId/comments text anchors', () => {
  it('stores a text-anchored comment on a document and answers it with the text anchor and no element anchor', async () => {
    const response = await served.send({
      method: 'POST',
      path: served.commentsPath(served.documentArtifactId),
      payload: { version: 1, body: 'Say how long', textAnchor },
    });

    expect(response).toMatchObject({
      statusCode: 201,
      body: { anchor: null, textAnchor, number: 1 },
    });
  });

  it('answers 400 for a text anchor on an artifact that is not a document and stores nothing', async () => {
    const response = await served.send({
      method: 'POST',
      path: served.commentsPath(served.artifactId),
      payload: { version: 1, body: 'Say how long', textAnchor },
    });

    expect(response).toMatchObject({
      statusCode: 400,
      body: { code: 'ARTIFACT_TEXT_ANCHOR_NOT_ALLOWED' },
    });
    expect(await served.commentCount()).toBe(0);
  });

  it.each([
    [
      'both an element anchor and a text anchor',
      { version: 1, body: 'Hello', anchor, textAnchor },
    ],
    [
      'a quote that ends before it starts',
      {
        version: 1,
        body: 'Hello',
        textAnchor: { ...textAnchor, sourceLines: { start: 5, end: 4 } },
      },
    ],
    [
      'an empty quote',
      { version: 1, body: 'Hello', textAnchor: { ...textAnchor, quote: '' } },
    ],
  ])(
    'answers 400 for %s on a document and stores nothing',
    async (_, payload) => {
      const response = await served.send({
        method: 'POST',
        path: served.commentsPath(served.documentArtifactId),
        payload,
      });

      expect(response.statusCode).toBe(400);
      expect(response.body).not.toMatchObject({
        code: 'ARTIFACT_TEXT_ANCHOR_NOT_ALLOWED',
      });
      expect(await served.commentCount()).toBe(0);
    },
  );
});

describe('GET /api/artifacts/:artifactId/comments', () => {
  it('lists every comment with its status, number, anchor, version and author, newest last', async () => {
    await served.send({
      method: 'POST',
      path: served.commentsPath(served.artifactId),
      payload: { version: 1, body: 'Pinned', anchor },
    });
    await served.postComment('General');

    const response = await served.send({
      method: 'GET',
      path: served.commentsPath(served.artifactId),
    });

    expect(response).toMatchObject({
      statusCode: 200,
      body: {
        comments: [
          {
            number: 1,
            body: 'Pinned',
            anchor,
            version: 1,
            authorName: 'Ada',
            status: 'open',
          },
          { number: 2, body: 'General', anchor: null, status: 'open' },
        ],
      },
    });
  });

  it("answers 404 for another workspace's artifact", async () => {
    const response = await served.send({
      method: 'GET',
      path: served.commentsPath(served.graceArtifactId),
    });

    expect(response.statusCode).toBe(404);
  });
});

describe('POST /api/artifacts/:artifactId/comments/:commentId/resolve', () => {
  it('resolves the comment and tells the workspace once, however many times it is asked', async () => {
    const id = await served.postComment('Fix this');
    served.published.length = 0;
    const path = `${served.commentsPath(served.artifactId)}/${id}/resolve`;

    const first = await served.send({ method: 'POST', path, payload: {} });
    const second = await served.send({ method: 'POST', path, payload: {} });

    expect(first).toMatchObject({
      statusCode: 200,
      body: { status: 'resolved' },
    });
    expect(second).toMatchObject({
      statusCode: 200,
      body: { status: 'resolved' },
    });
    expect(served.eventsOf('artifact.comments-changed')).toHaveLength(1);
  });

  it('answers 404 for a comment that does not exist and for another workspace’s artifact', async () => {
    const id = await served.postComment('Fix this');

    const missing = await served.send({
      method: 'POST',
      path: `${served.commentsPath(served.artifactId)}/${crypto.randomUUID()}/resolve`,
      payload: {},
    });
    const theirs = await served.send({
      method: 'POST',
      path: `${served.commentsPath(served.graceArtifactId)}/${id}/resolve`,
      payload: {},
    });

    expect([missing.statusCode, theirs.statusCode]).toEqual([404, 404]);
  });
});
