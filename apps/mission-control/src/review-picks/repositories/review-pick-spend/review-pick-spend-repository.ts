import { gte, lt, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import { reviewPickSpendTable } from '#src/review-picks/repositories/review-pick-spend/review-pick-spend-table.ts';
import type { OpenAiTokens } from '#src/spend/contracts/openai-spend.ts';

const repositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** One call's spend as the picker records it. */
export interface NewReviewPickSpend {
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
  /** Micro-USD spent on picking lines at or after `since`, failed attempts included. */
  spentSince(props: { since: Date }): Promise<number>;
  /** Deletes spend recorded strictly before `cutoff` and says how many rows went. */
  deleteSpentBefore(props: { cutoff: Date }): Promise<number>;
}

export class DrizzleReviewPickSpendRepository implements ReviewPickSpendRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof repositoryPropsSchema>) {
    this.database = repositoryPropsSchema.parse(props).database;
  }

  async record(spend: NewReviewPickSpend): Promise<void> {
    await this.database.system
      .insert(reviewPickSpendTable)
      .values({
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
          reviewPickSpendTable.pullRequestNodeId,
          reviewPickSpendTable.headSha,
          reviewPickSpendTable.spentAt,
        ],
      });
  }

  async spentSince(props: { since: Date }): Promise<number> {
    const [row] = await this.database.system
      .select({
        total: sql<string>`coalesce(sum(${reviewPickSpendTable.costMicroUsd}), 0)`,
      })
      .from(reviewPickSpendTable)
      .where(gte(reviewPickSpendTable.spentAt, props.since));
    return Number(row?.total ?? 0);
  }

  async deleteSpentBefore(props: { cutoff: Date }): Promise<number> {
    const deleted = await this.database.system
      .delete(reviewPickSpendTable)
      .where(lt(reviewPickSpendTable.spentAt, props.cutoff))
      .returning({ id: reviewPickSpendTable.id });
    return deleted.length;
  }
}
