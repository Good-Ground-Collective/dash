import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { GithubReconcile } from '#src/github-feed/services/github-reconcile/github-reconcile.ts';
import {
  IgnoringReviewRequestWatch,
  type ReviewRequestWatch,
} from '#src/github-feed/services/review-request-watch/review-request-watch.ts';
import { WorkflowCancellation } from '#src/platform/services/workflows/workflow-cancellation.ts';

const reviewRequestReportPropsSchema = z.object({
  reconcile: z.custom<Pick<GithubReconcile, 'reviewRequestedPullRequestIds'>>(),
  watch: z
    .custom<ReviewRequestWatch>()
    .default(() => new IgnoringReviewRequestWatch())
    .describe('Told which open pull requests an owner is asked to review.'),
});

/** What a read of a connection tells the watch once it has stored its pull requests. */
export interface ReviewRequestReport {
  /** Looks up the open pull requests the connection's owner is asked to review, in a step, and tells the watch. Runs from a workflow body, never inside the read step, because the watch may start workflows. A failure is logged and never thrown, so it cannot fail the read; only cancellation of the workflow is rethrown. Does nothing while the watch is not listening. */
  after(props: {
    connectionId: string;
    userId: string;
    workspaceId: string;
  }): Promise<void>;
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

  async after(props: {
    connectionId: string;
    userId: string;
    workspaceId: string;
  }): Promise<void> {
    if (this.watch.listening === false) {
      return;
    }
    const { connectionId, workspaceId } = props;
    try {
      const pullRequestNodeIds = await DBOS.runStep(
        () =>
          this.reconcile.reviewRequestedPullRequestIds({
            workspaceId,
            connectionId,
          }),
        { name: 'githubReviewRequestsOf' },
      );
      await this.watch.seen({ ...props, pullRequestNodeIds });
    } catch (error) {
      if (WorkflowCancellation.is(error)) {
        throw error;
      }
      DBOS.logger.warn(
        `Telling the review request watch about connection ${connectionId} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
