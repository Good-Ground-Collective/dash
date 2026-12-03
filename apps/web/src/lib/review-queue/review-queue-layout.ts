import type { FeedGroup } from '#lib/github-feed/feed-view.ts';
import type { FeedRow } from '#lib/github-feed/feed-rows.ts';
import {
  reviewGroupCopy,
  reviewGroupKeys,
  reviewQueueEmptyCopy,
} from '#lib/review-queue/review-request-groups.ts';

/** A snooze or unsnooze the person just made, before the feed has caught up. */
export interface SnoozeOverride {
  snoozedUntil: Date | null;
  /** What the feed said when the person acted. Once the feed says something else, it has caught up or moved on: the override is spent, and `settledIds` names it for removal. */
  feedSaid: Date | null;
  /** The head the person acted on. A push replaces the head and the server's snooze with it, so a row on another head is no longer the one the person snoozed or unsnoozed. */
  headSha: string;
}

export interface ReviewQueueContents {
  groups: FeedGroup[];
  fromBots: FeedRow[];
  snoozed: FeedRow[];
}

/** The review queue as the person sees it: the feed's groups, Dependency updates and Snoozed section with their own snoozes and unsnoozes laid over them. */
export class ReviewQueueLayout {
  /** The ids whose override is spent because the feed no longer says what it said when the person acted, or the row has moved to another head. A spent override must be removed, or it would apply again if the feed later returns to that value, such as a snooze cleared by a push. */
  static settledIds(props: {
    queue: ReviewQueueContents;
    overrides: ReadonlyMap<string, SnoozeOverride>;
  }): string[] {
    const { queue, overrides } = props;
    if (overrides.size === 0) return [];

    return ReviewQueueLayout.allRows(queue)
      .filter((row) => {
        const override = overrides.get(row.id);
        return (
          override !== undefined &&
          ((row.queue?.feedSnoozedUntil?.getTime() ?? null) !==
            (override.feedSaid?.getTime() ?? null) ||
            row.queue?.headSha !== override.headSha)
        );
      })
      .map((row) => row.id);
  }

  /** The queue after the overrides at `now`. A row whose snooze has lapsed returns to its group, oldest first. */
  static apply(props: {
    queue: ReviewQueueContents;
    overrides: ReadonlyMap<string, SnoozeOverride>;
    now: Date;
  }): ReviewQueueContents {
    const { queue, overrides, now } = props;
    if (overrides.size === 0) return queue;

    const rows = ReviewQueueLayout.allRows(queue);
    const wakesAt = (row: FeedRow): Date | null => {
      const feedSays = row.queue?.feedSnoozedUntil ?? null;
      const override = overrides.get(row.id);
      const applies =
        override !== undefined &&
        override.feedSaid?.getTime() === feedSays?.getTime();
      const until = applies ? override.snoozedUntil : feedSays;
      return until !== null && until.getTime() > now.getTime() ? until : null;
    };

    const asleep = rows
      .map((row) => ({ row, until: wakesAt(row) }))
      .filter(
        (entry): entry is { row: FeedRow; until: Date } => entry.until !== null,
      )
      .toSorted((a, b) => a.until.getTime() - b.until.getTime());
    const awake = rows.filter((row) => wakesAt(row) === null);

    return {
      groups: ReviewQueueLayout.groupsOf(
        awake.filter((row) => row.queue?.fromBot !== true),
      ),
      fromBots: ReviewQueueLayout.oldestFirst(
        awake.filter((row) => row.queue?.fromBot === true),
      ),
      snoozed: asleep.map((entry) =>
        ReviewQueueLayout.withSnooze(entry.row, entry.until),
      ),
    };
  }

  private static allRows(queue: ReviewQueueContents): FeedRow[] {
    return [
      ...queue.groups.flatMap((group) => group.rows),
      ...queue.fromBots,
      ...queue.snoozed,
    ];
  }

  private static oldestFirst(rows: readonly FeedRow[]): FeedRow[] {
    return rows.toSorted(
      (a, b) =>
        (a.queue?.createdAt.getTime() ?? 0) -
        (b.queue?.createdAt.getTime() ?? 0),
    );
  }

  private static withSnooze(row: FeedRow, until: Date): FeedRow {
    if (row.queue === undefined) return row;
    return { ...row, queue: { ...row.queue, snoozedUntil: until } };
  }

  private static groupsOf(rows: readonly FeedRow[]): FeedGroup[] {
    const groups = reviewGroupKeys.flatMap((key) => {
      const inGroup = ReviewQueueLayout.oldestFirst(
        rows.filter((row) => row.queue?.group === key),
      );
      return inGroup.length === 0
        ? []
        : [{ key, ...reviewGroupCopy[key], rows: inGroup }];
    });
    return groups.length > 0
      ? groups
      : [{ key: 'reviewRequests', ...reviewQueueEmptyCopy, rows: [] }];
  }
}
