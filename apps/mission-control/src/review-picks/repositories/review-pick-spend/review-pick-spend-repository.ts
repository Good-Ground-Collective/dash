import { and, eq, gte, lt, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import { reviewPickSpendTable } from '#src/review-picks/repositories/review-pick-spend/review-pick-spend-table.ts';
import type { OpenAiTokens } from '#src/spend/contracts/openai-spend.ts';

const repositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** One call's spend as the picker records it. */
export interface NewReviewPickSpend {
  workspaceId: string;
  userId: string;
  pullRequestNodeId: string;
  headSha: string;
  model: string | null;
  tokens: OpenAiTokens;
  costMicroUsd: number;
  spentAt: Date;
}

export interface ReviewPickSpendRepository {
  /** Stores what one call cost. A call already stored for the same pull request head at the same moment is not stored again. */
  record(spend: NewReviewPickSpend): Promise<void>;
  /**
   * Micro-USD the workspace spent on picking lines at or after `since`, failed attempts included.
   */
  spentSince(props: { since: Date; workspaceId: string }): Promise<number>;
  /** The same total over every workspace, which the deployment's one budget is metered against. */
  spentAcrossWorkspaces(props: { since: Date }): Promise<number>;
  /**
   * Deletes the workspace's spend recorded strictly before `cutoff` and says how many rows went.
   */
  deleteSpentBefore(props: {
    workspaceId: string;
    cutoff: Date;
  }): Promise<number>;
}

export class DrizzleReviewPickSpendRepository implements ReviewPickSpendRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof repositoryPropsSchema>) {
    this.database = repositoryPropsSchema.parse(props).database;
  }

  async record(spend: NewReviewPickSpend): Promise<void> {
    await this.database.inWorkspace(spend.workspaceId, (tx) =>
      tx
        .insert(reviewPickSpendTable)
        .values({
          workspaceId: spend.workspaceId,
          userId: spend.userId,
          pullRequestNodeId: spend.pullRequestNodeId,
          headSha: spend.headSha,
          model: spend.model,
          inputTokens: spend.tokens.input,
          cachedInputTokens: spend.tokens.cachedInput,
          outputTokens: spend.tokens.output,
          reasoningTokens: spend.tokens.reasoning,
          costMicroUsd: spend.costMicroUsd,
          spentAt: spend.spentAt,
        })
        .onConflictDoNothing({
          target: [
            reviewPickSpendTable.workspaceId,
            reviewPickSpendTable.pullRequestNodeId,
            reviewPickSpendTable.headSha,
            reviewPickSpendTable.spentAt,
          ],
        }),
    );
  }

  async spentSince(props: {
    since: Date;
    workspaceId: string;
  }): Promise<number> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({
          total: sql<string>`coalesce(sum(${reviewPickSpendTable.costMicroUsd}), 0)`,
        })
        .from(reviewPickSpendTable)
        .where(
          and(
            eq(reviewPickSpendTable.workspaceId, props.workspaceId),
            gte(reviewPickSpendTable.spentAt, props.since),
          ),
        ),
    );
    return Number(row?.total ?? 0);
  }

  async spentAcrossWorkspaces(props: { since: Date }): Promise<number> {
    const [row] = await this.database.system
      .select({
        total: sql<string>`coalesce(sum(${reviewPickSpendTable.costMicroUsd}), 0)`,
      })
      .from(reviewPickSpendTable)
      .where(gte(reviewPickSpendTable.spentAt, props.since));
    return Number(row?.total ?? 0);
  }

  async deleteSpentBefore(props: {
    workspaceId: string;
    cutoff: Date;
  }): Promise<number> {
    const deleted = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .delete(reviewPickSpendTable)
        .where(
          and(
            eq(reviewPickSpendTable.workspaceId, props.workspaceId),
            lt(reviewPickSpendTable.spentAt, props.cutoff),
          ),
        )
        .returning({ id: reviewPickSpendTable.id }),
    );
    return deleted.length;
  }
}
