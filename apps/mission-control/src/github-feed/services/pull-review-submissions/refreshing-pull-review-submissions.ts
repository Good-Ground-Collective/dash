import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import {
  githubPullRequestReviewedEventSchema,
  githubPullRequestReviewedEventType,
} from '#src/github-feed/contracts/github-feed-live-events.ts';
import type {
  PostedPullReview,
  PullReviewInput,
} from '#src/github-feed/contracts/pull-reviews/pull-review-request.ts';
import type { PullDetailsCache } from '#src/github-feed/services/pull-details-reader/pull-details-cache.ts';
import type { PullReviewSubmissions } from '#src/github-feed/services/pull-review-submissions/pull-review-submissions.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';

const refreshingPullReviewSubmissionsPropsSchema = z.object({
  inner: z.custom<PullReviewSubmissions>(),
  cache: z.custom<Pick<PullDetailsCache, 'forget'>>(),
  reconcile: z.custom<{
    owned(connectionId: string): Promise<void>;
    guest(connectionId: string): Promise<void>;
  }>(),
  liveEvents: z.custom<LiveEvents>(),
});

/**
 * Makes Dash show a review it just posted. A fresh review drops the pull request's cached
 * details, asks for a read of the connection that posted it, and tells the person's open tabs.
 * A key answered from its record changes nothing, and a failed refresh step is logged and
 * dropped: the review is already on GitHub, so the person still gets their answer.
 */
export class RefreshingPullReviewSubmissions implements PullReviewSubmissions {
  private readonly inner: PullReviewSubmissions;
  private readonly cache: Pick<PullDetailsCache, 'forget'>;
  private readonly reconcile: z.output<
    typeof refreshingPullReviewSubmissionsPropsSchema
  >['reconcile'];
  private readonly liveEvents: LiveEvents;

  constructor(
    props: z.input<typeof refreshingPullReviewSubmissionsPropsSchema>,
  ) {
    const valid = refreshingPullReviewSubmissionsPropsSchema.parse(props);
    this.inner = valid.inner;
    this.cache = valid.cache;
    this.reconcile = valid.reconcile;
    this.liveEvents = valid.liveEvents;
  }

  async submit(input: PullReviewInput): Promise<PostedPullReview> {
    const posted = await this.inner.submit(input);
    if (posted.replayed) {
      return posted;
    }

    await this.attempt('forget cached details', () => {
      this.cache.forget({ id: input.id });
    });
    await this.attempt('request a reconcile', async () =>
      this.requestReconcile(posted),
    );
    await this.attempt('publish the reviewed event', () => {
      this.liveEvents.publish({
        type: githubPullRequestReviewedEventType,
        audience: { kind: 'person', userId: input.userId },
        data: githubPullRequestReviewedEventSchema.parse({
          pullRequestId: input.id,
          event: posted.event,
        }),
      });
    });
    return posted;
  }

  private async requestReconcile(posted: PostedPullReview): Promise<void> {
    const { connectionId } = posted;
    if (connectionId === null) {
      return;
    }
    await (posted.connectionKind === 'owned'
      ? this.reconcile.owned(connectionId)
      : this.reconcile.guest(connectionId));
  }

  private async attempt(
    step: string,
    work: () => void | Promise<void>,
  ): Promise<void> {
    try {
      await work();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      DBOS.logger.warn(`After a posted review, failed to ${step}: ${reason}`);
    }
  }
}
