import { asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import { claudeTokenLoanTable } from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loans-table.ts';
import { claudeTokenTable } from '#src/agent-profiles/repositories/claude-tokens/claude-tokens-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleLentClaudeTokenRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** The transaction a claim is made in, so choosing a token stands or falls with it. */
export type ClaudeTokenTransaction = Parameters<
  Parameters<Database['orm']['transaction']>[0]
>[0];

const lentColumns = {
  agentProfileId: claudeTokenLoanTable.agentProfileId,
  pinned: claudeTokenLoanTable.pinned,
  id: claudeTokenTable.id,
  sealedToken: claudeTokenTable.sealedToken,
  brokenAt: claudeTokenTable.brokenAt,
  fiveHourUtilization: claudeTokenTable.fiveHourUtilization,
  fiveHourResetsAt: claudeTokenTable.fiveHourResetsAt,
  rateLimitStatus: claudeTokenTable.rateLimitStatus,
  lastUsedAt: claudeTokenTable.lastUsedAt,
};

/** A token as one agent profile has it on loan. */
export type LentClaudeToken = Pick<
  typeof claudeTokenTable.$inferSelect,
  | 'id'
  | 'sealedToken'
  | 'brokenAt'
  | 'fiveHourUtilization'
  | 'fiveHourResetsAt'
  | 'rateLimitStatus'
  | 'lastUsedAt'
> & { agentProfileId: string; pinned: boolean };

export interface LentClaudeTokenRepository {
  /** The tokens lent to the profile, each held to the end of the transaction, so two claims cannot choose from the same standing. */
  holdLentTo(props: {
    transaction: ClaudeTokenTransaction;
    agentProfileId: string;
  }): Promise<LentClaudeToken[]>;
  markUsed(props: {
    transaction: ClaudeTokenTransaction;
    claudeTokenId: string;
    at: Date;
  }): Promise<void>;
  /** The tokens lent to any of the profiles. */
  listLentTo(props: {
    agentProfileIds: readonly string[];
  }): Promise<LentClaudeToken[]>;
}

export class DrizzleLentClaudeTokenRepository implements LentClaudeTokenRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleLentClaudeTokenRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleLentClaudeTokenRepositoryPropsSchema.parse(props).database;
  }

  async holdLentTo(props: {
    transaction: ClaudeTokenTransaction;
    agentProfileId: string;
  }): Promise<LentClaudeToken[]> {
    return props.transaction
      .select(lentColumns)
      .from(claudeTokenLoanTable)
      .innerJoin(
        claudeTokenTable,
        eq(claudeTokenTable.id, claudeTokenLoanTable.claudeTokenId),
      )
      .where(eq(claudeTokenLoanTable.agentProfileId, props.agentProfileId))
      .orderBy(asc(claudeTokenTable.id))
      .for('no key update', { of: claudeTokenTable });
  }

  async markUsed(props: {
    transaction: ClaudeTokenTransaction;
    claudeTokenId: string;
    at: Date;
  }): Promise<void> {
    await props.transaction
      .update(claudeTokenTable)
      .set({ lastUsedAt: props.at })
      .where(eq(claudeTokenTable.id, props.claudeTokenId));
  }

  async listLentTo(props: {
    agentProfileIds: readonly string[];
  }): Promise<LentClaudeToken[]> {
    return this.database.orm
      .select(lentColumns)
      .from(claudeTokenLoanTable)
      .innerJoin(
        claudeTokenTable,
        eq(claudeTokenTable.id, claudeTokenLoanTable.claudeTokenId),
      )
      .where(
        inArray(claudeTokenLoanTable.agentProfileId, [
          ...props.agentProfileIds,
        ]),
      );
  }
}
