import { and, eq, lte } from 'drizzle-orm';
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
  /** Replaces the person's earlier snooze of the pull request. */
  snooze(props: {
    userId: string;
    pullRequestId: string;
    headSha: string;
    until: Date;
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
    await this.database.orm
      .delete(githubReviewSnoozeTable)
      .where(
        and(
          eq(githubReviewSnoozeTable.userId, props.userId),
          lte(githubReviewSnoozeTable.snoozedUntil, props.now),
        ),
      );

    return this.database.orm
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
  }): Promise<void> {
    const values = {
      userId: props.userId,
      pullRequestNodeId: props.pullRequestId,
      headSha: props.headSha,
      snoozedUntil: props.until,
    };
    await this.database.orm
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
          snoozedAt: new Date(),
        },
      });
  }

  async unsnooze(props: {
    userId: string;
    pullRequestId: string;
  }): Promise<boolean> {
    const removed = await this.database.orm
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
