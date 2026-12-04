import type {
  GuestPullRequestReviewSubmission,
  GuestPullRequestReviewWriter,
  PullRequestReviewSubmission,
  PullRequestReviewWriter,
  SubmittedPullRequestReview,
} from '@dash/integrations-core';

import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';

export const postedReview: SubmittedPullRequestReview = {
  id: '99',
  state: 'APPROVED',
  url: 'https://github.com/acme-labs/app/pull/7#pullrequestreview-99',
  submittedAt: '2026-12-03T12:00:05.000Z',
};

/** A review writer that records each submission and answers with a set review, or fails. */
export class FakeReviewWriter
  implements PullRequestReviewWriter, GuestPullRequestReviewWriter
{
  readonly submissions: (
    PullRequestReviewSubmission | GuestPullRequestReviewSubmission
  )[] = [];
  review: SubmittedPullRequestReview = postedReview;
  failure: Error | null = null;

  async submit(
    submission: PullRequestReviewSubmission | GuestPullRequestReviewSubmission,
  ): Promise<SubmittedPullRequestReview> {
    this.submissions.push(submission);
    await Promise.resolve();
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.review;
  }
}

/** The owned GitHub connections as a review writes through them: `write` gets a set token, or the connection fails first. */
export class FakeOwnedWriter implements Pick<
  OwnedConnections,
  'writeAsPerson'
> {
  readonly writers: string[] = [];
  failure: Error | null = null;

  async writeAsPerson<T>(props: {
    userId: string;
    write: (accessToken: string) => Promise<T>;
  }): Promise<T> {
    this.writers.push(props.userId);
    await Promise.resolve();
    if (this.failure !== null) {
      throw this.failure;
    }
    return props.write('synthetic-user-token');
  }
}
