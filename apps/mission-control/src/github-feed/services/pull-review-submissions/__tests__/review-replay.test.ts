import { PullRequestReviewRefusedError } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { adaId } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { postedReview } from '#src/github-feed/__tests__/support/pull-reviews/fake-review-writers.ts';
import {
  connectionId,
  PullReviewStateSetup,
} from '#src/github-feed/__tests__/support/pull-reviews/pull-review-state-setup.ts';
import {
  firstKey,
  PullReviewSubmissionsSetup,
} from '#src/github-feed/__tests__/support/pull-reviews/pull-review-submissions-setup.ts';

describe('ReviewReplay answering a key used again', () => {
  it('answers a submitted key from its record without a call', async () => {
    const setup = new PullReviewSubmissionsSetup();
    const submitter = await setup.submitter();
    const first = await submitter.submit(PullReviewSubmissionsSetup.input());

    const second = await submitter.submit(PullReviewSubmissionsSetup.input());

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
    ).resolves.toMatchObject({ url: postedReview.url });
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

describe('ReviewReplay answering a key still being posted', () => {
  it('answers a pending key with review in progress without a call', async () => {
    const setup = new PullReviewSubmissionsSetup();
    const submitter = await setup.submitter();
    await setup.records.begin({
      userId: adaId,
      idempotencyKey: firstKey,
      pullRequestId: 'PR_7',
      connectionId,
      connectionKind: 'owned',
      repository: 'acme-labs/app',
      number: 7,
      event: 'APPROVE',
      body: null,
      commitId: 'sha7',
      postedAs: 'Ada-Example',
      requestedAt: new Date(),
    });

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({ statusCode: 409, code: 'REVIEW_IN_PROGRESS' });
    expect(setup.ownedWriter.submissions).toEqual([]);
  });
});
