import { and, eq, gte, lt, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { OpenAiTokens } from '#src/spend/contracts/openai-spend.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { agentSummarySpendTable } from '#src/summaries/repositories/summary-spend/summary-spend-table.ts';

const repositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** One summary's spend as the workflow records it. */
export interface NewSummarySpend {
  workspaceId: string;
  userId: string;
  status: 'written' | 'failed';
  model: string | null;
  tokens: OpenAiTokens;
  costMicroUsd: number;
  spentAt: Date;
}

export interface SummarySpendRepository {
  /** Stores what one summary cost. */
  record(spend: NewSummarySpend): Promise<void>;
  /** Micro-USD the workspace spent on summaries at or after `since`, failed attempts included. */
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

export class DrizzleSummarySpendRepository implements SummarySpendRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof repositoryPropsSchema>) {
    this.database = repositoryPropsSchema.parse(props).database;
  }

  async record(spend: NewSummarySpend): Promise<void> {
    await this.database.inWorkspace(spend.workspaceId, (tx) =>
      tx.insert(agentSummarySpendTable).values({
        workspaceId: spend.workspaceId,
        userId: spend.userId,
        status: spend.status,
        model: spend.model,
        inputTokens: spend.tokens.input,
        cachedInputTokens: spend.tokens.cachedInput,
        outputTokens: spend.tokens.output,
        reasoningTokens: spend.tokens.reasoning,
        costMicroUsd: spend.costMicroUsd,
        spentAt: spend.spentAt,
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
          total: sql<string>`coalesce(sum(${agentSummarySpendTable.costMicroUsd}), 0)`,
        })
        .from(agentSummarySpendTable)
        .where(
          and(
            eq(agentSummarySpendTable.workspaceId, props.workspaceId),
            gte(agentSummarySpendTable.spentAt, props.since),
          ),
        ),
    );
    return Number(row?.total ?? 0);
  }

  async spentAcrossWorkspaces(props: { since: Date }): Promise<number> {
    const [row] = await this.database.system
      .select({
        total: sql<string>`coalesce(sum(${agentSummarySpendTable.costMicroUsd}), 0)`,
      })
      .from(agentSummarySpendTable)
      .where(gte(agentSummarySpendTable.spentAt, props.since));
    return Number(row?.total ?? 0);
  }

  async deleteSpentBefore(props: {
    workspaceId: string;
    cutoff: Date;
  }): Promise<number> {
    const deleted = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .delete(agentSummarySpendTable)
        .where(
          and(
            eq(agentSummarySpendTable.workspaceId, props.workspaceId),
            lt(agentSummarySpendTable.spentAt, props.cutoff),
          ),
        )
        .returning({ id: agentSummarySpendTable.id }),
    );
    return deleted.length;
  }
}
