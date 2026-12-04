import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpPullReviews } from '#lib/api/pull-reviews/pull-reviews.ts';

const allowed = { allowed: true, reason: null };
const reviewState = {
  pullRequestId: 'PR_1',
  connectionKind: 'owned',
  postsAs: 'ada-example',
  headSha: 'abc123',
  actions: { approve: allowed, requestChanges: allowed, comment: allowed },
};
const posted = {
  submissionId: 's1',
  event: 'APPROVE',
  state: 'APPROVED',
  url: 'https://github.com/acme-labs/api/pull/1#pullrequestreview-1',
  submittedAt: '2026-12-04T10:00:00.000Z',
  postedAs: 'ada-example',
};
const key = '6f1c2d0e-3b5a-4c7d-8e9f-0a1b2c3d4e5f';

class RecordingFetch {
  readonly calls: { url: string; init: RequestInit | undefined }[] = [];

  readonly fetch: typeof fetch = async (input, init) => {
    this.calls.push({ url: String(input), init });
    return Response.json(init?.method === 'POST' ? posted : reviewState);
  };

  static client(recording: RecordingFetch): HttpPullReviews {
    return new HttpPullReviews({
      baseUrl: 'https://api.example.test/mc',
      fetch: recording.fetch,
    });
  }
}

describe('HttpPullReviews', () => {
  it('reads the review state with credentials, encoding the id', async () => {
    const recording = new RecordingFetch();

    const result = await RecordingFetch.client(recording).state({
      id: 'PR 1',
    });

    expect(result).toEqual(reviewState);
    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/integrations/github/pulls/PR%201/review-state',
    );
    expect(recording.calls[0]?.init).toMatchObject({
      method: 'GET',
      credentials: 'include',
    });
    expect(recording.calls[0]?.init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('keeps a block reason whose code Dash does not know yet', async () => {
    const blocked = {
      allowed: false,
      reason: { code: 'brand-new-code', message: 'Not right now.' },
    };
    const client = new HttpPullReviews({
      baseUrl: 'https://api.example.test',
      fetch: async () =>
        Response.json({
          ...reviewState,
          actions: { ...reviewState.actions, approve: blocked },
        }),
    });

    const result = await client.state({ id: 'PR_1' });

    expect(result.actions.approve.reason).toEqual({
      code: 'brand-new-code',
      message: 'Not right now.',
    });
  });

  it('posts the review with the head the person saw', async () => {
    const recording = new RecordingFetch();

    const result = await RecordingFetch.client(recording).submit({
      id: 'PR_1',
      event: 'REQUEST_CHANGES',
      body: 'Please add tests.',
      commitId: 'abc123',
      idempotencyKey: key,
    });

    expect(result).toEqual(posted);
    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/integrations/github/pulls/PR_1/reviews',
    );
    expect(recording.calls[0]?.init).toMatchObject({
      method: 'POST',
      credentials: 'include',
      body: JSON.stringify({
        event: 'REQUEST_CHANGES',
        body: 'Please add tests.',
        commitId: 'abc123',
        idempotencyKey: key,
      }),
    });
  });
});

describe('HttpPullReviews refusals', () => {
  it('rejects with Mission Control’s code when it refuses', async () => {
    const client = new HttpPullReviews({
      baseUrl: 'https://api.example.test',
      fetch: async () =>
        Response.json(
          { code: 'REVIEW_HEAD_MOVED', message: 'moved' },
          { status: 409 },
        ),
    });
    const submit = client.submit({
      id: 'PR_1',
      event: 'APPROVE',
      commitId: 'abc123',
      idempotencyKey: key,
    });

    await expect(submit).rejects.toBeInstanceOf(MissionControlError);
    await expect(submit).rejects.toMatchObject({
      status: 409,
      code: 'REVIEW_HEAD_MOVED',
    });
  });

  it('rejects a review state that does not match the contract', async () => {
    const client = new HttpPullReviews({
      baseUrl: 'https://api.example.test',
      fetch: async () => Response.json({ pullRequestId: 'PR_1' }),
    });

    await expect(client.state({ id: 'PR_1' })).rejects.toThrow();
  });
});
