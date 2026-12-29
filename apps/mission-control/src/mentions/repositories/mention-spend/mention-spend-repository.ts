import { and, eq, gte, lt, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { OpenAiTokens } from '#src/spend/contracts/openai-spend.ts';
import { mentionSpendTable } from '#src/mentions/repositories/mention-spend/mention-spend-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const repositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** One call's spend as the classification records it. */
export interface NewMentionSpend {
  workspaceId: string;
  userId: string;
  mentionId: string;
  status: 'classified' | 'failed';
  model: string | null;
  tokens: OpenAiTokens;
  costMicroUsd: number;
  spentAt: Date;
}

export interface MentionSpendRepository {
  /** Stores what one call to the Decisions API cost. A call already stored for the same mention at the same moment is not stored again. */
  record(spend: NewMentionSpend): Promise<void>;
  /**
   * Micro-USD the workspace spent on judging mentions at or after `since`, failed attempts
   * included.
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

export class DrizzleMentionSpendRepository implements MentionSpendRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof repositoryPropsSchema>) {
    this.database = repositoryPropsSchema.parse(props).database;
  }

  async record(spend: NewMentionSpend): Promise<void> {
    await this.database.inWorkspace(spend.workspaceId, (tx) =>
      tx
        .insert(mentionSpendTable)
        .values({
          workspaceId: spend.workspaceId,
          userId: spend.userId,
          mentionId: spend.mentionId,
          status: spend.status,
          model: spend.model,
          inputTokens: spend.tokens.input,
          cachedInputTokens: spend.tokens.cachedInput,
          costMicroUsd: spend.costMicroUsd,
          spentAt: spend.spentAt,
        })
        .onConflictDoNothing({
          target: [mentionSpendTable.mentionId, mentionSpendTable.spentAt],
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
          total: sql<string>`coalesce(sum(${mentionSpendTable.costMicroUsd}), 0)`,
        })
        .from(mentionSpendTable)
        .where(
          and(
            eq(mentionSpendTable.workspaceId, props.workspaceId),
            gte(mentionSpendTable.spentAt, props.since),
          ),
        ),
    );
    return Number(row?.total ?? 0);
  }

  async spentAcrossWorkspaces(props: { since: Date }): Promise<number> {
    const [row] = await this.database.system
      .select({
        total: sql<string>`coalesce(sum(${mentionSpendTable.costMicroUsd}), 0)`,
      })
      .from(mentionSpendTable)
      .where(gte(mentionSpendTable.spentAt, props.since));
    return Number(row?.total ?? 0);
  }

  async deleteSpentBefore(props: {
    workspaceId: string;
    cutoff: Date;
  }): Promise<number> {
    const deleted = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .delete(mentionSpendTable)
        .where(
          and(
            eq(mentionSpendTable.workspaceId, props.workspaceId),
            lt(mentionSpendTable.spentAt, props.cutoff),
          ),
        )
        .returning({ id: mentionSpendTable.id }),
    );
    return deleted.length;
  }
}
