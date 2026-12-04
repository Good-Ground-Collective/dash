import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type { PullReviewsClient } from '#lib/api/pull-reviews/pull-reviews.ts';
import { PullReviewFlow } from '#lib/pull-view/pull-review-flow.ts';

const input = {
  id: 'PR_1',
  event: 'APPROVE',
  commitId: 'abc123',
  idempotencyKey: '6f1c2d0e-3b5a-4c7d-8e9f-0a1b2c3d4e5f',
} as const;

class Clients {
  static rejecting(cause: Error): PullReviewFlow {
    const client: PullReviewsClient = {
      state: async () => Promise.reject(cause),
      submit: async () => Promise.reject(cause),
    };
    return new PullReviewFlow({ client });
  }

  static refusing(props: {
    status: number;
    code?: string;
    message?: string;
  }): PullReviewFlow {
    return Clients.rejecting(
      new MissionControlError({ path: 'reviews', ...props }),
    );
  }
}

describe('PullReviewFlow', () => {
  it('reports the review GitHub now holds', async () => {
    const client: PullReviewsClient = {
      state: async () => Promise.reject(new TypeError('unused')),
      submit: async () => ({
        submissionId: 's1',
        event: 'APPROVE',
        state: 'APPROVED',
        url: 'https://github.com/acme-labs/api/pull/1#pullrequestreview-1',
        submittedAt: '2026-12-04T10:00:00.000Z',
        postedAs: 'ada-example',
      }),
    };

    await expect(new PullReviewFlow({ client }).post(input)).resolves.toEqual({
      kind: 'posted',
      state: 'APPROVED',
      url: 'https://github.com/acme-labs/api/pull/1#pullrequestreview-1',
    });
  });

  it('reports a lost session', async () => {
    const flow = Clients.refusing({ status: 401, code: 'SIGN_IN_REQUIRED' });

    await expect(flow.post(input)).resolves.toEqual({ kind: 'signed-out' });
  });

  it('reports a moved head as stale', async () => {
    const flow = Clients.refusing({ status: 409, code: 'REVIEW_HEAD_MOVED' });

    await expect(flow.post(input)).resolves.toEqual({ kind: 'stale' });
  });

  it.each([
    'REVIEW_OWN_PULL_REQUEST',
    'REVIEW_NOT_OPEN',
    'REVIEW_NOT_PERMITTED',
    'GITHUB_AUTHORIZE_AGAIN',
    'REVIEW_THROTTLED',
    'PULL_REQUEST_RATE_LIMITED',
    'REVIEW_REFUSED',
    'REVIEW_IN_PROGRESS',
    'GUEST_TOKEN_REJECTED',
    'PULL_REQUEST_FORBIDDEN',
  ])('shows Mission Control’s message for %s', async (code) => {
    const flow = Clients.refusing({
      status: 403,
      code,
      message: 'Mission Control says why.',
    });

    await expect(flow.post(input)).resolves.toEqual({
      kind: 'problem',
      message: 'Mission Control says why.',
    });
  });
});

describe('PullReviewFlow problems', () => {
  it('reports an unknown outcome in Mission Control’s words, apart from a refusal', async () => {
    const flow = Clients.refusing({
      status: 503,
      code: 'REVIEW_OUTCOME_UNKNOWN',
      message: 'Reload and check the reviews on the pull request.',
    });

    await expect(flow.post(input)).resolves.toEqual({
      kind: 'unknown',
      message: 'Reload and check the reviews on the pull request.',
    });
  });

  it('treats a reused key as a fault of Dash, not something to show', async () => {
    const flow = Clients.refusing({
      status: 422,
      code: 'REVIEW_KEY_REUSED',
      message: 'internal detail',
    });

    await expect(flow.post(input)).resolves.toEqual({
      kind: 'problem',
      message: 'Dash couldn’t post your review. Try again.',
    });
  });

  it('gives a fixed message for a code it does not know', async () => {
    const flow = Clients.refusing({
      status: 500,
      code: 'SOMETHING_ELSE',
      message: 'internal detail',
    });

    await expect(flow.post(input)).resolves.toEqual({
      kind: 'problem',
      message: 'Dash couldn’t post your review. Try again.',
    });
  });

  it('gives the fixed message when the request itself failed', async () => {
    const flow = Clients.rejecting(new TypeError('network down'));

    await expect(flow.post(input)).resolves.toEqual({
      kind: 'problem',
      message: 'Dash couldn’t post your review. Try again.',
    });
  });
});
