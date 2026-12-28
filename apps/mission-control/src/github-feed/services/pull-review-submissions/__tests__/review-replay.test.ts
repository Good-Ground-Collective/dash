import {
  PullRequestRateLimitedError,
  PullRequestReviewRefusedError,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { adaId } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { postedReview } from '#src/github-feed/__tests__/support/pull-reviews/fake-review-writers.ts';
import {
  connectionId,
  reviewHeadSha,
  PullReviewStateSetup,
} from '#src/github-feed/__tests__/support/pull-reviews/pull-review-state-setup.ts';
import {
  firstKey,
  PullReviewSubmissionsSetup,
} from '#src/github-feed/__tests__/support/pull-reviews/pull-review-submissions-setup.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

describe('ReviewReplay answering a key used again', () => {
  it('answers a submitted key from its record without a call', async () => {
    const setup = new PullReviewSubmissionsSetup();
    const submitter = await setup.submitter();
    const first = await submitter.submit(PullReviewSubmissionsSetup.input());

    const second = await submitter.submit(PullReviewSubmissionsSetup.input());

    expect(second.submittedAt).toBe(first.submittedAt);
    expect(second).toMatchObject({
      submissionId: first.submissionId,
      state: 'APPROVED',
      url: postedReview.url,
      postedAs: 'Ada-Example',
    });
    expect(setup.ownedWriter.submissions).toHaveLength(1);
    expect(setup.records.rows).toHaveLength(1);
  });

  it('answers a submitted key even after the head moved', async () => {
    const setup = new PullReviewSubmissionsSetup();
    const submitter = await setup.submitter();
    await submitter.submit(PullReviewSubmissionsSetup.input());
    setup.target = PullReviewStateSetup.owned({ headSha: 'newer' });

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).resolves.toMatchObject({ url: postedReview.url, replayed: true });
  });

  it('answers a failed key with the stored code’s error without a call', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.ownedWriter.failure = new PullRequestReviewRefusedError({
      repository: 'acme-labs/app',
      reason: 'other',
      message: 'Unprocessable',
    });
    const submitter = await setup.submitter();
    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({ code: 'REVIEW_REFUSED' });

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({ statusCode: 422, code: 'REVIEW_REFUSED' });
    expect(setup.ownedWriter.submissions).toHaveLength(1);
  });
});

describe('ReviewReplay answering a failed key', () => {
  it('keeps answering the stored rate limit without a second call', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.ownedWriter.failure = new PullRequestRateLimitedError({
      repository: 'acme-labs/app',
      resetAt: new Date('2026-12-03T13:00:00Z'),
    });
    const submitter = await setup.submitter();
    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({ code: 'PULL_REQUEST_RATE_LIMITED' });

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({
      statusCode: 429,
      code: 'PULL_REQUEST_RATE_LIMITED',
    });
    expect(setup.ownedWriter.submissions).toHaveLength(1);
  });
});

describe('ReviewReplay answering a key used for a different review', () => {
  it.each([
    ['event', { event: 'COMMENT' as const }],
    ['pull request', { id: 'PR_8' }],
    ['commit', { commitId: 'b'.repeat(40) }],
  ])('refuses a key reused with another %s', async (_name, overrides) => {
    const setup = new PullReviewSubmissionsSetup();
    const submitter = await setup.submitter();
    await submitter.submit(PullReviewSubmissionsSetup.input());
    setup.target = PullReviewStateSetup.owned({
      nodeId: 'PR_8',
      headSha: 'b'.repeat(40),
    });

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input(overrides)),
    ).rejects.toMatchObject({ statusCode: 422, code: 'REVIEW_KEY_REUSED' });
    expect(setup.ownedWriter.submissions).toHaveLength(1);
  });

  it('refuses a pending key reused with another event', async () => {
    const setup = new PullReviewSubmissionsSetup();
    const submitter = await setup.submitter();
    await setup.records.begin({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      idempotencyKey: firstKey,
      pullRequestId: 'PR_7',
      connectionId,
      connectionKind: 'owned',
      repository: 'acme-labs/app',
      number: 7,
      event: 'APPROVE',
      body: null,
      commitId: reviewHeadSha,
      postedAs: 'Ada-Example',
      requestedAt: new Date(),
    });

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input({ event: 'COMMENT' })),
    ).rejects.toMatchObject({ code: 'REVIEW_KEY_REUSED' });
  });
});

describe('ReviewReplay answering a key still being posted', () => {
  const requestedAt = new Date('2026-12-04T10:00:00.000Z');

  async function pendingSetup(now: Date) {
    const setup = new PullReviewSubmissionsSetup();
    const submitter = await setup.submitter({ now: () => now });
    await setup.records.begin({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      idempotencyKey: firstKey,
      pullRequestId: 'PR_7',
      connectionId,
      connectionKind: 'owned',
      repository: 'acme-labs/app',
      number: 7,
      event: 'APPROVE',
      body: null,
      commitId: reviewHeadSha,
      postedAs: 'Ada-Example',
      requestedAt,
    });
    return { setup, submitter };
  }

  it('answers a pending key with review in progress without a call', async () => {
    const { setup, submitter } = await pendingSetup(
      new Date(requestedAt.getTime() + 5 * 60 * 1000),
    );

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({ statusCode: 409, code: 'REVIEW_IN_PROGRESS' });
    expect(setup.ownedWriter.submissions).toEqual([]);
  });

  it('answers a key pending for over five minutes with an unknown outcome without a call', async () => {
    const { setup, submitter } = await pendingSetup(
      new Date(requestedAt.getTime() + 5 * 60 * 1000 + 1),
    );

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'REVIEW_OUTCOME_UNKNOWN',
    });
    expect(setup.ownedWriter.submissions).toEqual([]);
  });

  it('answers the key of a review whose record was never finished with an unknown outcome once it is stale, without a second post', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.records.finishFailure = new Error('database down');
    let now = requestedAt;
    const submitter = await setup.submitter({ now: () => now });
    await submitter.submit(PullReviewSubmissionsSetup.input());
    now = new Date(requestedAt.getTime() + 5 * 60 * 1000 + 1);

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'REVIEW_OUTCOME_UNKNOWN',
    });
    expect(setup.ownedWriter.submissions).toHaveLength(1);
  });
});
