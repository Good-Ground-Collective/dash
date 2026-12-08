import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpArtifactComments } from '#lib/api/artifact-comments/http-artifact-comments.ts';

const artifactId = 'd0000000-0000-4000-8000-000000000001';

const stored = {
  id: 'f0000000-0000-4000-8000-000000000001',
  artifactId,
  version: 3,
  variantKey: null,
  authorUserId: 'a0000000-0000-4000-8000-000000000001',
  authorName: 'Ada',
  body: 'Tighten the rows.',
  anchor: null,
  textAnchor: null,
  number: 1,
  status: 'open',
  addressedInVersion: null,
  createdAt: '2026-12-04T12:00:00.000Z',
  updatedAt: '2026-12-04T12:00:00.000Z',
};

class RecordingFetch {
  readonly calls: { url: string; init: RequestInit | undefined }[] = [];

  private readonly response: () => Response;

  constructor(props: { response: () => Response }) {
    this.response = props.response;
  }

  readonly fetch: typeof fetch = async (input, init) => {
    this.calls.push({ url: String(input), init });
    return this.response();
  };
}

describe('HttpArtifactComments', () => {
  it('lists the comments of an artifact with credentials', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json({ comments: [stored] }),
    });
    const client = new HttpArtifactComments({
      baseUrl: 'https://api.example.test',
      fetch: recording.fetch,
    });

    const [comment] = await client.list({ artifactId });

    expect(recording.calls[0]?.url).toBe(
      `https://api.example.test/api/artifacts/${artifactId}/comments`,
    );
    expect(recording.calls[0]?.init).toMatchObject({ credentials: 'include' });
    expect(comment).toMatchObject({ body: 'Tighten the rows.', anchor: null });
    expect(comment?.createdAt).toEqual(new Date('2026-12-04T12:00:00.000Z'));
  });

  it('posts a general note as the version and the body, with no anchor', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json(stored, { status: 201 }),
    });
    const client = new HttpArtifactComments({
      baseUrl: 'https://api.example.test',
      fetch: recording.fetch,
    });

    const posted = await client.postNote({
      artifactId,
      version: 3,
      body: 'Tighten the rows.',
    });

    const [call] = recording.calls;
    expect(call?.init).toMatchObject({
      method: 'POST',
      credentials: 'include',
    });
    expect(JSON.parse(String(call?.init?.body))).toEqual({
      version: 3,
      body: 'Tighten the rows.',
    });
    expect(posted.id).toBe(stored.id);
  });
});

describe('HttpArtifactComments pinned comments', () => {
  it('posts a pinned comment with its version, variant, body and anchor', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json(stored, { status: 201 }),
    });
    const client = new HttpArtifactComments({
      baseUrl: 'https://api.example.test',
      fetch: recording.fetch,
    });
    const anchor = {
      selector: '#total',
      textSnippet: 'Total',
      box: { x: 1, y: 2, width: 30, height: 10 },
      viewportWidth: 420,
    };

    await client.postPinned({
      artifactId,
      version: 3,
      variantKey: 'A',
      body: 'Round it.',
      anchor,
    });

    const [call] = recording.calls;
    expect(call?.url).toBe(
      `https://api.example.test/api/artifacts/${artifactId}/comments`,
    );
    expect(JSON.parse(String(call?.init?.body))).toEqual({
      version: 3,
      variantKey: 'A',
      body: 'Round it.',
      anchor,
    });
  });

  it('resolves a comment with an empty POST and reads it back', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json({ ...stored, status: 'resolved' }),
    });
    const client = new HttpArtifactComments({
      baseUrl: 'https://api.example.test',
      fetch: recording.fetch,
    });

    const resolved = await client.resolve({ artifactId, commentId: stored.id });

    const [call] = recording.calls;
    expect(call?.url).toBe(
      `https://api.example.test/api/artifacts/${artifactId}/comments/${stored.id}/resolve`,
    );
    expect(call?.init).toMatchObject({ method: 'POST', body: null });
    expect(resolved.status).toBe('resolved');
  });
});

describe('HttpArtifactComments refusals', () => {
  it('rejects with Mission Control’s refusal', async () => {
    const client = new HttpArtifactComments({
      baseUrl: 'https://api.example.test',
      fetch: async () =>
        Response.json({ code: 'ARTIFACT_NOT_FOUND' }, { status: 404 }),
    });

    await expect(client.list({ artifactId })).rejects.toBeInstanceOf(
      MissionControlError,
    );
  });
});

describe('HttpArtifactComments comments on a passage', () => {
  it('posts a comment on a passage with its text anchor and no element anchor, and reads the anchor back', async () => {
    const textAnchor = {
      quote: 'grouped layout',
      prefix: 'moves to the ',
      suffix: ' next week.',
      sourceLines: { start: 3, end: 3 },
    };
    const recording = new RecordingFetch({
      response: () => Response.json({ ...stored, textAnchor }, { status: 201 }),
    });
    const client = new HttpArtifactComments({
      baseUrl: 'https://api.example.test',
      fetch: recording.fetch,
    });

    const posted = await client.postPassage({
      artifactId,
      version: 3,
      variantKey: 'reading',
      body: 'Say when.',
      textAnchor,
    });

    const [call] = recording.calls;
    expect(call?.url).toBe(
      `https://api.example.test/api/artifacts/${artifactId}/comments`,
    );
    expect(JSON.parse(String(call?.init?.body))).toEqual({
      version: 3,
      variantKey: 'reading',
      body: 'Say when.',
      textAnchor,
    });
    expect(posted.textAnchor).toEqual(textAnchor);
  });
});
