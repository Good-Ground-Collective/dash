import { and, eq, lte, or } from 'drizzle-orm';
import { z } from 'zod';

import type { ReviewSnooze } from '#src/github-feed/contracts/review-snooze.ts';
import { githubReviewSnoozeTable } from '#src/github-feed/repositories/review-snoozes/review-snoozes-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const repositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** What each person has snoozed. Every call touches only the rows of the person it names. */
export interface ReviewSnoozeRepository {
  /** Deletes the person's snoozes that ended by `now`, then answers the rest. */
  activeFor(props: { userId: string; now: Date }): Promise<ReviewSnooze[]>;
  /** Replaces the person's earlier snooze of the pull request, recording `snoozedAt` as when they snoozed. */
  snooze(props: {
    userId: string;
    pullRequestId: string;
    headSha: string;
    until: Date;
    snoozedAt: Date;
  }): Promise<void>;
  /** Deletes the person's snoozes made at the head each names, so one made again at a newer head since is kept. */
  forgetMoved(props: {
    userId: string;
    snoozes: readonly { pullRequestId: string; headSha: string }[];
  }): Promise<void>;
  /** Whether the person had snoozed it. */
  unsnooze(props: { userId: string; pullRequestId: string }): Promise<boolean>;
}

export class DrizzleReviewSnoozeRepository implements ReviewSnoozeRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof repositoryPropsSchema>) {
    this.database = repositoryPropsSchema.parse(props).database;
  }

  async activeFor(props: {
    userId: string;
    now: Date;
  }): Promise<ReviewSnooze[]> {
    await this.database.system
      .delete(githubReviewSnoozeTable)
      .where(
        and(
          eq(githubReviewSnoozeTable.userId, props.userId),
          lte(githubReviewSnoozeTable.snoozedUntil, props.now),
        ),
      );

    return this.database.system
      .select({
        pullRequestId: githubReviewSnoozeTable.pullRequestNodeId,
        headSha: githubReviewSnoozeTable.headSha,
        until: githubReviewSnoozeTable.snoozedUntil,
      })
      .from(githubReviewSnoozeTable)
      .where(eq(githubReviewSnoozeTable.userId, props.userId))
      .orderBy(githubReviewSnoozeTable.pullRequestNodeId);
  }

  async snooze(props: {
    userId: string;
    pullRequestId: string;
    headSha: string;
    until: Date;
    snoozedAt: Date;
  }): Promise<void> {
    const values = {
      userId: props.userId,
      pullRequestNodeId: props.pullRequestId,
      headSha: props.headSha,
      snoozedUntil: props.until,
      snoozedAt: props.snoozedAt,
    };
    await this.database.system
      .insert(githubReviewSnoozeTable)
      .values(values)
      .onConflictDoUpdate({
        target: [
          githubReviewSnoozeTable.userId,
          githubReviewSnoozeTable.pullRequestNodeId,
        ],
        set: {
          headSha: props.headSha,
          snoozedUntil: props.until,
          snoozedAt: props.snoozedAt,
        },
      });
  }

  async forgetMoved(props: {
    userId: string;
    snoozes: readonly { pullRequestId: string; headSha: string }[];
  }): Promise<void> {
    if (props.snoozes.length === 0) {
      return;
    }
    await this.database.system
      .delete(githubReviewSnoozeTable)
      .where(
        and(
          eq(githubReviewSnoozeTable.userId, props.userId),
          or(
            ...props.snoozes.map((snooze) =>
              and(
                eq(
                  githubReviewSnoozeTable.pullRequestNodeId,
                  snooze.pullRequestId,
                ),
                eq(githubReviewSnoozeTable.headSha, snooze.headSha),
              ),
            ),
          ),
        ),
      );
  }

  async unsnooze(props: {
    userId: string;
    pullRequestId: string;
  }): Promise<boolean> {
    const removed = await this.database.system
      .delete(githubReviewSnoozeTable)
      .where(
        and(
          eq(githubReviewSnoozeTable.userId, props.userId),
          eq(githubReviewSnoozeTable.pullRequestNodeId, props.pullRequestId),
        ),
      )
      .returning({ id: githubReviewSnoozeTable.pullRequestNodeId });
    return removed.length > 0;
  }
}
