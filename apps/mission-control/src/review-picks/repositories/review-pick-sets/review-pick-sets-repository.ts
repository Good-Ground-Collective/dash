import { eq, lte } from 'drizzle-orm';
import { z } from 'zod';

import {
  type ReviewPickSet,
  reviewPickSetSchema,
} from '#src/review-picks/contracts/review-pick-set.ts';
import { reviewPickSetTable } from '#src/review-picks/repositories/review-pick-sets/review-pick-sets-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const repositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface ReviewPickSetsRepository {
  /** Stores the run as the pull request's pick set, replacing the one before it unless that one is of a later run, so a late replay of an older run never overwrites a newer head's set. */
  store(set: ReviewPickSet): Promise<void>;
  /** The pull request's latest pick set, or `null` when none was stored. */
  latest(props: { nodeId: string }): Promise<ReviewPickSet | null>;
}

export class DrizzleReviewPickSetsRepository implements ReviewPickSetsRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof repositoryPropsSchema>) {
    this.database = repositoryPropsSchema.parse(props).database;
  }

  async store(set: ReviewPickSet): Promise<void> {
    const row = {
      headSha: set.headSha,
      status: set.status,
      picks: set.picks,
      truncated: set.truncated,
      dropped: set.dropped,
      model: set.model,
      failure: set.failure,
      pickedAt: set.pickedAt,
    };
    await this.database.orm
      .insert(reviewPickSetTable)
      .values({ pullRequestNodeId: set.nodeId, ...row })
      .onConflictDoUpdate({
        target: reviewPickSetTable.pullRequestNodeId,
        set: row,
        setWhere: lte(reviewPickSetTable.pickedAt, set.pickedAt),
      });
  }

  async latest(props: { nodeId: string }): Promise<ReviewPickSet | null> {
    const [row] = await this.database.orm
      .select()
      .from(reviewPickSetTable)
      .where(eq(reviewPickSetTable.pullRequestNodeId, props.nodeId));
    if (row === undefined) {
      return null;
    }

    const { pullRequestNodeId, ...rest } = row;
    return reviewPickSetSchema.parse({ nodeId: pullRequestNodeId, ...rest });
  }
}
