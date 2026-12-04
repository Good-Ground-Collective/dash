import {
  PullRequestReviewForbiddenError,
  PullRequestReviewRefusedError,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { postedReview } from '#src/github-feed/__tests__/support/pull-reviews/fake-review-writers.ts';
import { PullReviewSubmissionsSetup } from '#src/github-feed/__tests__/support/pull-reviews/pull-review-submissions-setup.ts';

const repository = 'acme-labs/app';

describe('RecordedPullReviewSubmissions when bookkeeping fails after GitHub answered', () => {
  it('still answers a guest review when recording access fails', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.useGuestTarget();
    setup.guestTokens.recordFailure = new Error('vault down');
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).resolves.toMatchObject({ state: 'APPROVED', postedAs: 'guest-login' });
    expect(setup.warnings).toEqual([
      'After a posted review, failed to record guest review access: vault down',
    ]);
  });

  it('still answers a posted review when finishing its record fails', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.records.finishFailure = new Error('database down');
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).resolves.toMatchObject({ state: 'APPROVED', url: postedReview.url });
    expect(setup.warnings).toEqual([
      'After a posted review, failed to finish the review record: database down',
    ]);
  });

  it('still answers the translated error when finishing a failed record fails', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.ownedWriter.failure = new PullRequestReviewRefusedError({
      repository,
      reason: 'other',
      message: 'Unprocessable',
    });
    setup.records.finishFailure = new Error('database down');
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({ statusCode: 422, code: 'REVIEW_REFUSED' });
    expect(setup.warnings).toEqual([
      'After a posted review, failed to finish the failed review record: database down',
    ]);
  });

  it('still answers the translated error when recording missing access fails', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.useGuestTarget();
    setup.guestWriter.failure = new PullRequestReviewForbiddenError({
      repository,
      missingPermission: true,
    });
    setup.guestTokens.recordFailure = new Error('vault down');
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({ code: 'REVIEW_NOT_PERMITTED' });
  });
});

describe('RecordedPullReviewSubmissions when the bookkeeping report itself fails', () => {
  it('still answers a posted review when the logger throws while reporting a lost record', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.records.finishFailure = new Error('database down');
    setup.loggerFailure = new Error('logger down');
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).resolves.toMatchObject({ state: 'APPROVED', url: postedReview.url });
  });

  it('still answers the translated error when the logger throws while reporting a lost failed record', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.ownedWriter.failure = new PullRequestReviewRefusedError({
      repository,
      reason: 'other',
      message: 'Unprocessable',
    });
    setup.records.finishFailure = new Error('database down');
    setup.loggerFailure = new Error('logger down');
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({ statusCode: 422, code: 'REVIEW_REFUSED' });
  });
});
