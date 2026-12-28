import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import { reviewPickTriggerTable } from '#src/review-picks/repositories/review-pick-triggers/review-pick-triggers-table.ts';

const repositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface ReviewPickTriggersRepository {
  /** Records the first request of the person's review on each pull request in the workspace, and answers the node ids it had not recorded before. */
  recordFirst(props: {
    userId: string;
    workspaceId: string;
    nodeIds: readonly string[];
    requestedAt: Date;
  }): Promise<string[]>;
}

export class DrizzleReviewPickTriggersRepository implements ReviewPickTriggersRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof repositoryPropsSchema>) {
    this.database = repositoryPropsSchema.parse(props).database;
  }

  async recordFirst(props: {
    userId: string;
    workspaceId: string;
    nodeIds: readonly string[];
    requestedAt: Date;
  }): Promise<string[]> {
    if (props.nodeIds.length === 0) {
      return [];
    }

    const inserted = await this.database.system
      .insert(reviewPickTriggerTable)
      .values(
        props.nodeIds.map((nodeId) => ({
          userId: props.userId,
          workspaceId: props.workspaceId,
          pullRequestNodeId: nodeId,
          firstRequestedAt: props.requestedAt,
        })),
      )
      .onConflictDoNothing()
      .returning({ nodeId: reviewPickTriggerTable.pullRequestNodeId });
    return inserted.map(({ nodeId }) => nodeId);
  }
}
