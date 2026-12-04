import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { GithubReconcile } from '#src/github-feed/services/github-reconcile/github-reconcile.ts';
import {
  IgnoringReviewRequestWatch,
  type ReviewRequestWatch,
} from '#src/github-feed/services/review-request-watch/review-request-watch.ts';

const reviewRequestReportPropsSchema = z.object({
  reconcile: z.custom<Pick<GithubReconcile, 'reviewRequestedPullRequestIds'>>(),
  watch: z
    .custom<ReviewRequestWatch>()
    .default(() => new IgnoringReviewRequestWatch())
    .describe('Told which open pull requests an owner is asked to review.'),
});

/** What a read of a connection tells the watch once it has stored its pull requests. */
export interface ReviewRequestReport {
  /** Looks up the open pull requests the connection's owner is asked to review, in a step, and tells the watch. Runs from a workflow body, never inside the read step, because the watch may start workflows. */
  after(props: { connectionId: string; userId: string }): Promise<void>;
}

export class SteppedReviewRequestReport implements ReviewRequestReport {
  private readonly reconcile: Pick<
    GithubReconcile,
    'reviewRequestedPullRequestIds'
  >;
  private readonly watch: ReviewRequestWatch;

  constructor(props: z.input<typeof reviewRequestReportPropsSchema>) {
    const parsed = reviewRequestReportPropsSchema.parse(props);
    this.reconcile = parsed.reconcile;
    this.watch = parsed.watch;
  }

  async after(props: { connectionId: string; userId: string }): Promise<void> {
    const { connectionId } = props;
    const pullRequestNodeIds = await DBOS.runStep(
      () => this.reconcile.reviewRequestedPullRequestIds({ connectionId }),
      { name: 'githubReviewRequestsOf' },
    );
    await this.watch.seen({ ...props, pullRequestNodeIds });
  }
}
