import { type FeedRow, FeedRows } from '#lib/github-feed/feed-rows.ts';
import {
  type ReviewGroupKey,
  type SnoozablePullRequest,
  ReviewRequestGroups,
} from '#lib/review-queue/review-request-groups.ts';

export interface ReviewQueueRowSet {
  byGroup: Record<ReviewGroupKey, FeedRow[]>;
  /** The requests from bot accounts, awake at `now`, oldest first. */
  fromBots: FeedRow[];
  /** The requests snoozed at `now`, soonest to wake first. */
  snoozed: FeedRow[];
}

/** Turns review requests into the rows of the queue: one list per group and the snoozed ones apart. */
export class ReviewQueueRows {
  /** The rows of `requests` as of `now`, oldest request first within each group. */
  static of(props: {
    requests: readonly SnoozablePullRequest[];
    now: Date;
  }): ReviewQueueRowSet {
    const oldestFirst = props.requests.toSorted(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
    );
    const split = ReviewRequestGroups.split(oldestFirst, props.now);
    const rowOf = (pull: SnoozablePullRequest): FeedRow =>
      FeedRows.reviewQueueRequest(pull, ReviewRequestGroups.placementOf(pull));
    const wakeTime = (pull: SnoozablePullRequest): number =>
      pull.snoozedUntil?.getTime() ?? 0;

    return {
      byGroup: {
        needsHuman: split.needsHuman.map(rowOf),
        botApproved: split.botApproved.map(rowOf),
        waitingOnAuthor: split.waitingOnAuthor.map(rowOf),
      },
      fromBots: split.fromBots.map(rowOf),
      snoozed: split.snoozed
        .toSorted((a, b) => wakeTime(a) - wakeTime(b))
        .map(rowOf),
    };
  }
}
