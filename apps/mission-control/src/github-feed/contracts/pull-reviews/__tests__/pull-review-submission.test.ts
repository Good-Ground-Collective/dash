import { describe, expect, it } from 'vitest';

import { finishPullReviewSubmissionPropsSchema } from '#src/github-feed/contracts/pull-reviews/pull-review-submission.ts';

class SubmittedFinishes {
  static withUrl(githubReviewUrl: string) {
    return {
      workspaceId: '30000000-0000-4000-8000-000000000001',
      userId: '10000000-0000-4000-8000-000000000001',
      id: '20000000-0000-4000-8000-000000000001',
      finishedAt: new Date('2026-12-03T12:00:05.000Z'),
      outcome: { status: 'submitted', githubReviewId: '99', githubReviewUrl },
    };
  }
}

describe('finishPullReviewSubmissionPropsSchema', () => {
  it('accepts an https review url', () => {
    expect(
      finishPullReviewSubmissionPropsSchema.safeParse(
        SubmittedFinishes.withUrl(
          'https://github.com/acme/app/pull/7#review-99',
        ),
      ).success,
    ).toBe(true);
  });

  it('rejects a review url that is not a web url', () => {
    expect(
      finishPullReviewSubmissionPropsSchema.safeParse(
        SubmittedFinishes.withUrl('javascript:alert(1)'),
      ).success,
    ).toBe(false);
  });
});
