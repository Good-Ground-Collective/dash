import { gte, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { BriefingTokens } from '#src/briefing/contracts/briefing-written.ts';
import { mentionSpendTable } from '#src/mentions/repositories/mention-spend/mention-spend-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const repositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** One call's spend as the classification records it. */
export interface NewMentionSpend {
  userId: string;
  mentionId: string;
  status: 'classified' | 'failed';
  model: string | null;
  tokens: BriefingTokens;
  costMicroUsd: number;
  spentAt: Date;
}

export interface MentionSpendRepository {
  /** Stores what one call to the Decisions API cost. A call already stored for the same mention at the same moment is not stored again. */
  record(spend: NewMentionSpend): Promise<void>;
  /** Micro-USD spent on judging mentions at or after `since`, failed attempts included. */
  spentSince(props: { since: Date }): Promise<number>;
}

export class DrizzleMentionSpendRepository implements MentionSpendRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof repositoryPropsSchema>) {
    this.database = repositoryPropsSchema.parse(props).database;
  }

  async record(spend: NewMentionSpend): Promise<void> {
    await this.database.orm
      .insert(mentionSpendTable)
      .values({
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
      });
  }

  async spentSince(props: { since: Date }): Promise<number> {
    const [row] = await this.database.orm
      .select({
        total: sql<string>`coalesce(sum(${mentionSpendTable.costMicroUsd}), 0)`,
      })
      .from(mentionSpendTable)
      .where(gte(mentionSpendTable.spentAt, props.since));
    return Number(row?.total ?? 0);
  }
}
