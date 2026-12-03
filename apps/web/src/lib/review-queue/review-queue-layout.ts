import type { FeedGroup } from '#lib/github-feed/feed-view.ts';
import type { FeedRow } from '#lib/github-feed/feed-rows.ts';
import type { ReviewQueueRowSet } from '#lib/review-queue/review-queue-rows.ts';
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

/** The rows asleep at a clock, soonest to wake first with their wake time, and the rows awake. */
interface SnoozePartition {
  asleep: { row: FeedRow; until: Date }[];
  awake: FeedRow[];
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
    queue: ReviewQueueContents | ReviewQueueRowSet;
    overrides: ReadonlyMap<string, SnoozeOverride>;
  }): string[] {
    const { queue, overrides } = props;
    if (overrides.size === 0) return [];

    return ReviewQueueLayout.rowsOf(queue)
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

    const { asleep, awake } = ReviewQueueLayout.partition({
      rows: ReviewQueueLayout.rowsOf(queue),
      overrides,
      now,
    });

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

  /** How many requests sit in the groups once the overrides are laid over the feed's `queue` at `now`: awake and not from a bot. This is the Review requests tab's count. */
  static groupedCount(props: {
    queue: ReviewQueueRowSet;
    overrides: ReadonlyMap<string, SnoozeOverride>;
    now: Date;
  }): number {
    const { queue, overrides, now } = props;
    const rows = ReviewQueueLayout.rowsOf(queue);
    return ReviewQueueLayout.partition({ rows, overrides, now }).awake.filter(
      (row) => row.queue?.fromBot !== true,
    ).length;
  }

  private static partition(props: {
    rows: FeedRow[];
    overrides: ReadonlyMap<string, SnoozeOverride>;
    now: Date;
  }): SnoozePartition {
    const { rows, overrides, now } = props;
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
    return { asleep, awake: rows.filter((row) => wakesAt(row) === null) };
  }

  private static rowsOf(
    queue: ReviewQueueContents | ReviewQueueRowSet,
  ): FeedRow[] {
    const grouped =
      'byGroup' in queue
        ? reviewGroupKeys.flatMap((key) => queue.byGroup[key])
        : queue.groups.flatMap((group) => group.rows);
    return [...grouped, ...queue.fromBots, ...queue.snoozed];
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
