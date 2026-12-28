import { and, eq, lte } from 'drizzle-orm';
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
  /** Stores the run as the workspace's pick set for the pull request, replacing the one before it unless that one is of a later run, so a late replay of an older run never overwrites a newer head's set. */
  store(props: { workspaceId: string; set: ReviewPickSet }): Promise<void>;
  /** The workspace's latest pick set for the pull request, or `null` when it stored none. */
  latest(props: {
    workspaceId: string;
    nodeId: string;
  }): Promise<ReviewPickSet | null>;
}

export class DrizzleReviewPickSetsRepository implements ReviewPickSetsRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof repositoryPropsSchema>) {
    this.database = repositoryPropsSchema.parse(props).database;
  }

  async store(props: {
    workspaceId: string;
    set: ReviewPickSet;
  }): Promise<void> {
    const { workspaceId, set } = props;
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
    await this.database.system
      .insert(reviewPickSetTable)
      .values({ workspaceId, pullRequestNodeId: set.nodeId, ...row })
      .onConflictDoUpdate({
        target: [
          reviewPickSetTable.workspaceId,
          reviewPickSetTable.pullRequestNodeId,
        ],
        set: row,
        setWhere: lte(reviewPickSetTable.pickedAt, set.pickedAt),
      });
  }

  async latest(props: {
    workspaceId: string;
    nodeId: string;
  }): Promise<ReviewPickSet | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(reviewPickSetTable)
        .where(
          and(
            eq(reviewPickSetTable.workspaceId, props.workspaceId),
            eq(reviewPickSetTable.pullRequestNodeId, props.nodeId),
          ),
        ),
    );
    if (row === undefined) {
      return null;
    }

    const { pullRequestNodeId, workspaceId: _, ...rest } = row;
    return reviewPickSetSchema.parse({ nodeId: pullRequestNodeId, ...rest });
  }
}
