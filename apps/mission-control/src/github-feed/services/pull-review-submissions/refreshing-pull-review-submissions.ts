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
import { ReviewOutcomeUnknownError } from '#src/github-feed/services/pull-review-submissions/pull-review-submission-errors.ts';
import {
  AfterAnswer,
  type BookkeepingLogger,
} from '#src/github-feed/services/pull-review-submissions/after-answer.ts';
import type { PullReviewSubmissions } from '#src/github-feed/services/pull-review-submissions/pull-review-submissions.ts';
import type { WorkspacePersonLiveEvent } from '#src/live/contracts/live-event.ts';
import type { LiveEventPublisher } from '#src/live/services/live-events/live-events.ts';

const refreshingPullReviewSubmissionsPropsSchema = z.object({
  inner: z.custom<PullReviewSubmissions>(),
  cache: z.custom<Pick<PullDetailsCache, 'forget'>>(),
  reconcile: z.custom<{
    owned(connectionId: string): Promise<void>;
    guest(connectionId: string): Promise<void>;
  }>(),
  liveEvents: z.custom<LiveEventPublisher<WorkspacePersonLiveEvent>>(),
  logger: z
    .custom<BookkeepingLogger>()
    .optional()
    .describe(
      'Receives refresh failures that are dropped; defaults to the workflow logger.',
    ),
});

/**
 * Makes Dash show a review it just posted. A fresh review drops the pull request's cached
 * details, asks for a read of the connection that posted it, and tells the person's open tabs.
 * A key answered from its record changes nothing, and a failed refresh step is logged and
 * dropped: the review is already on GitHub, so the person still gets their answer. When GitHub's
 * outcome is unknown the review may be posted, so the cached details are dropped too and the
 * error is still thrown. The reconcile request joins a read of the connection that is already
 * running, so the stored feed can stay stale until the next scheduled read (about a minute for
 * an owned connection, the next guest slot for a guest one), while the person's open tabs and
 * the pull request's details are refreshed immediately.
 */
export class RefreshingPullReviewSubmissions implements PullReviewSubmissions {
  private readonly inner: PullReviewSubmissions;
  private readonly cache: Pick<PullDetailsCache, 'forget'>;
  private readonly reconcile: z.output<
    typeof refreshingPullReviewSubmissionsPropsSchema
  >['reconcile'];
  private readonly liveEvents: LiveEventPublisher<WorkspacePersonLiveEvent>;
  private readonly afterAnswer: AfterAnswer;

  constructor(
    props: z.input<typeof refreshingPullReviewSubmissionsPropsSchema>,
  ) {
    const valid = refreshingPullReviewSubmissionsPropsSchema.parse(props);
    this.inner = valid.inner;
    this.cache = valid.cache;
    this.reconcile = valid.reconcile;
    this.liveEvents = valid.liveEvents;
    this.afterAnswer = new AfterAnswer({ logger: valid.logger });
  }

  async submit(input: PullReviewInput): Promise<PostedPullReview> {
    let posted: PostedPullReview;
    try {
      posted = await this.inner.submit(input);
    } catch (error) {
      if (error instanceof ReviewOutcomeUnknownError) {
        await this.forget(input);
      }
      throw error;
    }
    if (posted.replayed) {
      return posted;
    }

    await this.forget(input);
    await this.afterAnswer.bestEffort('request a reconcile', async () =>
      this.requestReconcile(posted),
    );
    await this.afterAnswer.bestEffort('publish the reviewed event', () => {
      this.liveEvents.publish({
        type: githubPullRequestReviewedEventType,
        audience: {
          kind: 'person',
          userId: input.userId,
          workspaceId: input.workspaceId,
        },
        data: githubPullRequestReviewedEventSchema.parse({
          pullRequestId: input.id,
          event: posted.event,
        }),
      });
    });
    return posted;
  }

  private async forget(input: PullReviewInput): Promise<void> {
    await this.afterAnswer.bestEffort('forget cached details', () => {
      this.cache.forget({ id: input.id });
    });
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
}
