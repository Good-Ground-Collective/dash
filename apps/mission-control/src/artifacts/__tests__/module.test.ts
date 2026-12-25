import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ArtifactFixtures } from '#src/artifacts/__tests__/support/artifact-world.ts';
import {
  ArtifactCommentsHarness,
  type CommentsResponse,
} from '#src/artifacts/exposures/artifact-comments-routes/__tests__/support/artifact-comments-harness.ts';

const listSchema = z.object({
  artifacts: z.array(z.object({ artifactId: z.string() })),
});

let served: ArtifactCommentsHarness;
let commentId: string;
/** The rows the harness's memberships are read from, taken before a request can have Better Auth's memory adapter replace the table. */
let members: ArtifactCommentsHarness['accounts']['tables']['workspaceMember'];

beforeEach(async () => {
  served = await ArtifactCommentsHarness.start();
  members = served.accounts.tables.workspaceMember;
  await served.artifacts.markAccepted({
    versionId: ArtifactFixtures.envelope(1),
  });
  commentId = await served.postComment('Tighten the spacing');
  served.published.length = 0;
});

afterEach(async () => {
  await served.stop();
});

/** What the tests here ask of the artifact routes. */
class ArtifactRequests {
  /** Every request a person can make of Ada's artifact, sent with `headers`. */
  static all(
    headers: Record<string, string | undefined>,
  ): Promise<CommentsResponse[]> {
    const artifact = `/api/artifacts/${served.artifactId}`;
    const comments = served.commentsPath(served.artifactId);
    return Promise.all([
      served.send({ method: 'GET', path: '/api/artifacts', headers }),
      served.send({ method: 'GET', path: artifact, headers }),
      served.send({ method: 'GET', path: comments, headers }),
      served.send({
        method: 'POST',
        path: comments,
        payload: { version: 1, body: 'Hello' },
        headers,
      }),
      served.send({
        method: 'POST',
        path: `${comments}/${commentId}/resolve`,
        payload: {},
        headers,
      }),
    ]);
  }

  /** Checks that Ada's comment is still the only one, still open, and that nobody was told of a change. */
  static async expectNothingChanged(): Promise<void> {
    const listed = await served.send({
      method: 'GET',
      path: served.commentsPath(served.artifactId),
    });

    expect(listed).toMatchObject({
      body: { comments: [{ id: commentId, status: 'open' }] },
    });
    expect(await served.commentCount()).toBe(1);
    expect(served.published).toEqual([]);
  }
}

describe('the artifact routes refuse', () => {
  it('a signed-out request with 401', async () => {
    const responses = await ArtifactRequests.all({ cookie: undefined });

    expect(responses.map(({ statusCode }) => statusCode)).toEqual([
      401, 401, 401, 401, 401,
    ]);
    await ArtifactRequests.expectNothingChanged();
  });

  it('an API key with 401', async () => {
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

    const responses = await ArtifactRequests.all({
      cookie: undefined,
      authorization: `Bearer ${created.apiKey.secret}`,
    });

    expect(responses.map(({ statusCode }) => statusCode)).toEqual([
      401, 401, 401, 401, 401,
    ]);
    await ArtifactRequests.expectNothingChanged();
  });

  it('a signed-in person with no active workspace with 409', async () => {
    const cookie = await served.accounts.signIn({
      email: 'noor@example.com',
      inNoWorkspace: true,
    });

    const responses = await ArtifactRequests.all({ cookie });

    expect(responses).toMatchObject(
      Array.from({ length: 5 }, () => ({
        statusCode: 409,
        body: { code: 'NO_ACTIVE_WORKSPACE' },
      })),
    );
    await ArtifactRequests.expectNothingChanged();
  });

  it('a session naming a workspace the person has left with 409', async () => {
    members.splice(
      members.findIndex(({ userId }) => userId === served.linusId),
      1,
    );

    const responses = await ArtifactRequests.all({
      cookie: served.colleagueCookie,
    });

    expect(responses).toMatchObject(
      Array.from({ length: 5 }, () => ({
        statusCode: 409,
        body: { code: 'NO_ACTIVE_WORKSPACE' },
      })),
    );
    await ArtifactRequests.expectNothingChanged();
  });
});

describe('the artifact routes across workspaces', () => {
  it('list none of another workspace’s artifacts and answer not found for one, as for one that does not exist', async () => {
    const [list, ...onTheArtifact] = await ArtifactRequests.all({
      cookie: served.otherCookie,
    });
    const missing = await served.send({
      method: 'GET',
      path: `/api/artifacts/${crypto.randomUUID()}`,
      headers: { cookie: served.otherCookie },
    });

    expect(listSchema.parse(list?.body).artifacts).toEqual([]);
    expect(onTheArtifact.map(({ statusCode }) => statusCode)).toEqual([
      404, 404, 404, 404,
    ]);
    expect(onTheArtifact[0]?.body).toEqual(missing.body);
    await ArtifactRequests.expectNothingChanged();
  });

  it('let a second member list, open, read, comment and resolve', async () => {
    const headers = { cookie: served.colleagueCookie };
    const artifact = `/api/artifacts/${served.artifactId}`;
    const comments = served.commentsPath(served.artifactId);

    const list = await served.send({
      method: 'GET',
      path: '/api/artifacts',
      headers,
    });
    const detail = await served.send({
      method: 'GET',
      path: artifact,
      headers,
    });
    const read = await served.send({ method: 'GET', path: comments, headers });
    const posted = await served.send({
      method: 'POST',
      path: comments,
      payload: { version: 1, body: 'Agreed' },
      headers,
    });
    const resolved = await served.send({
      method: 'POST',
      path: `${comments}/${commentId}/resolve`,
      payload: {},
      headers,
    });

    expect(listSchema.parse(list.body).artifacts).toEqual([
      { artifactId: served.artifactId },
    ]);
    expect(detail).toMatchObject({ statusCode: 200 });
    expect(read).toMatchObject({ body: { comments: [{ id: commentId }] } });
    expect(posted).toMatchObject({
      statusCode: 201,
      body: { authorUserId: served.linusId, authorName: 'Linus' },
    });
    expect(resolved).toMatchObject({
      statusCode: 200,
      body: { status: 'resolved' },
    });
    expect(served.eventsOf('artifact.comments-changed')).toHaveLength(4);
  });
});
