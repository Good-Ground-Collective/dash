import { z } from 'zod';

import {
  githubReviewSnoozeChangedEventSchema,
  githubReviewSnoozeChangedEventType,
} from '#src/github-feed/contracts/github-feed-live-events.ts';
import type { ReviewSnoozeResult } from '#src/github-feed/contracts/review-snoozes.ts';
import { ReviewSnoozeInPastError } from '#src/github-feed/errors.ts';
import type { ReviewSnoozeRepository } from '#src/github-feed/repositories/review-snoozes/review-snooze-repository.ts';
import type { WorkspacePersonLiveEvent } from '#src/live/contracts/live-event.ts';
import type { LiveEventPublisher } from '#src/live/services/live-events/live-events.ts';

const publishingReviewSnoozesPropsSchema = z.object({
  snoozes: z.custom<ReviewSnoozeRepository>(),
  liveEvents: z.custom<LiveEventPublisher<WorkspacePersonLiveEvent>>(),
  now: z
    .custom<() => Date>((value) => value instanceof Function)
    .default(() => () => new Date()),
});

export interface ReviewSnoozes {
  /** Hides the person's review request until `until`, or until its head is no longer `headSha`, replacing an earlier snooze, and publishes `github.review-request.snoozed` to the person as something of `workspaceId`, the workspace they are acting in. Without one nothing is published, because no feed of theirs is showing. Rejects with `ReviewSnoozeInPastError` when `until` is not in the future. */
  snooze(props: {
    userId: string;
    workspaceId: string | null;
    pullRequestId: string;
    headSha: string;
    until: Date;
  }): Promise<ReviewSnoozeResult>;
  /** Shows the request again. Succeeds when nothing was snoozed, and publishes only when a snooze was removed. */
  unsnooze(props: {
    userId: string;
    workspaceId: string | null;
    pullRequestId: string;
  }): Promise<ReviewSnoozeResult>;
}

export class PublishingReviewSnoozes implements ReviewSnoozes {
  private readonly snoozes: ReviewSnoozeRepository;
  private readonly liveEvents: LiveEventPublisher<WorkspacePersonLiveEvent>;
  private readonly now: () => Date;

  constructor(props: z.input<typeof publishingReviewSnoozesPropsSchema>) {
    const parsed = publishingReviewSnoozesPropsSchema.parse(props);
    this.snoozes = parsed.snoozes;
    this.liveEvents = parsed.liveEvents;
    this.now = parsed.now;
  }

  async snooze(props: {
    userId: string;
    workspaceId: string | null;
    pullRequestId: string;
    headSha: string;
    until: Date;
  }): Promise<ReviewSnoozeResult> {
    const snoozedAt = this.now();
    if (props.until <= snoozedAt) {
      throw new ReviewSnoozeInPastError();
    }
    const { workspaceId, ...snooze } = props;
    await this.snoozes.snooze({ ...snooze, snoozedAt });
    return this.publish({
      userId: props.userId,
      workspaceId,
      pullRequestId: props.pullRequestId,
      snoozedUntil: props.until.toISOString(),
    });
  }

  async unsnooze(props: {
    userId: string;
    workspaceId: string | null;
    pullRequestId: string;
  }): Promise<ReviewSnoozeResult> {
    const { userId, workspaceId, pullRequestId } = props;
    const removed = await this.snoozes.unsnooze({ userId, pullRequestId });
    const result = { pullRequestId, snoozedUntil: null };
    return removed ? this.publish({ userId, workspaceId, ...result }) : result;
  }

  private publish(props: {
    userId: string;
    workspaceId: string | null;
    pullRequestId: string;
    snoozedUntil: string | null;
  }): ReviewSnoozeResult {
    const { userId, workspaceId, ...result } = props;
    if (workspaceId !== null) {
      this.liveEvents.publish({
        type: githubReviewSnoozeChangedEventType,
        audience: { kind: 'person', userId, workspaceId },
        data: githubReviewSnoozeChangedEventSchema.parse(result),
      });
    }
    return result;
  }
}
