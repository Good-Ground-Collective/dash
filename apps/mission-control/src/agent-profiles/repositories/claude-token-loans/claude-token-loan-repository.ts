import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import {
  AgentProfileNotFoundError,
  ClaudeTokenNotFoundError,
} from '#src/agent-profiles/errors.ts';
import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import { claudeTokenLoanTable } from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loans-table.ts';
import type { LoanReplacement } from '#src/agent-profiles/repositories/claude-token-loans/loan-replacement.ts';
import { claudeTokenTable } from '#src/agent-profiles/repositories/claude-tokens/claude-tokens-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleClaudeTokenLoanRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** When `pinned`, runs of the agent use this token ahead of the others while it is not broken and still opens. A pinned token that has reached a limit is still used. */
export interface LentProfile {
  agentProfileId: string;
  pinned: boolean;
}

export interface ClaudeTokenLoanRepository {
  /**
   * Replaces the tokens lent to the profile all together, or changes nothing. Throws `AgentProfileNotFoundError` for a profile that is not the owner's, and `ClaudeTokenNotFoundError` for a token that is not.
   * Answers the id of every token that was lent to the profile before or is now.
   */
  replace(replacement: LoanReplacement): Promise<string[]>;
  /** The profiles each token is lent to, by token id. A token lent to none has no entry. */
  listFor(props: {
    claudeTokenIds: readonly string[];
  }): Promise<Map<string, LentProfile[]>>;
}

type Transaction = Parameters<Parameters<Database['orm']['transaction']>[0]>[0];

export class DrizzleClaudeTokenLoanRepository implements ClaudeTokenLoanRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleClaudeTokenLoanRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleClaudeTokenLoanRepositoryPropsSchema.parse(props).database;
  }

  async replace(replacement: LoanReplacement): Promise<string[]> {
    const { agentProfileId, loans } = replacement;
    return this.database.orm.transaction(async (transaction) => {
      await this.lockProfile(transaction, replacement);
      await this.lockOwnedTokens(transaction, replacement);

      const before = await transaction
        .delete(claudeTokenLoanTable)
        .where(eq(claudeTokenLoanTable.agentProfileId, agentProfileId))
        .returning({ claudeTokenId: claudeTokenLoanTable.claudeTokenId });
      if (loans.length > 0) {
        await transaction
          .insert(claudeTokenLoanTable)
          .values(loans.map((loan) => ({ ...loan, agentProfileId })));
      }
      return [
        ...new Set(
          [...before, ...loans].map(({ claudeTokenId }) => claudeTokenId),
        ),
      ];
    });
  }

  async listFor(props: {
    claudeTokenIds: readonly string[];
  }): Promise<Map<string, LentProfile[]>> {
    const rows = await this.database.orm
      .select()
      .from(claudeTokenLoanTable)
      .where(
        inArray(claudeTokenLoanTable.claudeTokenId, [...props.claudeTokenIds]),
      )
      .orderBy(asc(claudeTokenLoanTable.agentProfileId));

    const loans = new Map<string, LentProfile[]>();
    for (const { claudeTokenId, ...loan } of rows) {
      loans.set(claudeTokenId, [...(loans.get(claudeTokenId) ?? []), loan]);
    }
    return loans;
  }

  /** Holds the profile's row to the end of the transaction, so two replacements of its loans run one after the other. */
  private async lockProfile(
    transaction: Transaction,
    replacement: LoanReplacement,
  ): Promise<void> {
    const [profile] = await transaction
      .select({ id: agentProfileTable.id })
      .from(agentProfileTable)
      .where(
        and(
          eq(agentProfileTable.id, replacement.agentProfileId),
          eq(agentProfileTable.ownerUserId, replacement.ownerUserId),
        ),
      )
      .for('update');
    if (profile === undefined) {
      throw new AgentProfileNotFoundError(replacement);
    }
  }

  /** Holds each token's row to the end of the transaction, so none is removed before its loan is written. */
  private async lockOwnedTokens(
    transaction: Transaction,
    replacement: LoanReplacement,
  ): Promise<void> {
    const claudeTokenIds = replacement.loans.map((loan) => loan.claudeTokenId);
    const rows = await transaction
      .select({ id: claudeTokenTable.id })
      .from(claudeTokenTable)
      .where(
        and(
          inArray(claudeTokenTable.id, claudeTokenIds),
          eq(claudeTokenTable.ownerUserId, replacement.ownerUserId),
        ),
      )
      .for('key share');

    const owned = new Set(rows.map(({ id }) => id));
    const unowned = claudeTokenIds.find((id) => !owned.has(id));
    if (unowned !== undefined) {
      throw new ClaudeTokenNotFoundError({ claudeTokenId: unowned });
    }
  }
}
