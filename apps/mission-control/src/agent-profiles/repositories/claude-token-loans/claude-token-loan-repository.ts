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
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';
import { workspaceMemberTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const drizzleClaudeTokenLoanRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** When `pinned`, runs of the agent use this token ahead of the others while it is not broken, still opens and is not rejected for having reached a limit. */
export interface LentProfile {
  agentProfileId: string;
  pinned: boolean;
}

export type WithdrawLoans = (
  transaction: Transaction,
  claudeTokenIds: string[],
) => Promise<void>;

export interface ClaudeTokenLoanRepository {
  /**
   * Replaces the tokens the lender lends the profile all together, or changes nothing. Other people's loans stay. Throws `AgentProfileNotFoundError` for a profile that is not the workspace's or a lender who is not in that workspace, and `ClaudeTokenNotFoundError` for a token that is not the lender's.
   * Answers the id of every token the lender had lent to the profile before or lends it now.
   * When some are no longer lent, `withdraw` is given their ids first, in the same transaction.
   */
  replace(
    replacement: LoanReplacement,
    withdraw?: WithdrawLoans,
  ): Promise<string[]>;
  /** The workspace's profiles each token is lent to, by token id, leaving out those of a lender who has left it. A token lent to none of them has no entry. */
  listFor(props: {
    claudeTokenIds: readonly string[];
    workspaceId: string;
  }): Promise<Map<string, LentProfile[]>>;
}

export class DrizzleClaudeTokenLoanRepository implements ClaudeTokenLoanRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleClaudeTokenLoanRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleClaudeTokenLoanRepositoryPropsSchema.parse(props).database;
  }

  async replace(
    replacement: LoanReplacement,
    withdraw?: WithdrawLoans,
  ): Promise<string[]> {
    const { agentProfileId, lenderUserId, loans } = replacement;
    return this.database.inWorkspace(replacement.workspaceId, async (tx) => {
      await this.lockLender(tx, replacement);
      await this.lockProfile(tx, replacement);
      await this.withdrawDropped(tx, replacement, withdraw);
      await this.lockOwnedTokens(tx, replacement);

      const before = await tx
        .delete(claudeTokenLoanTable)
        .where(
          and(
            eq(claudeTokenLoanTable.agentProfileId, agentProfileId),
            eq(claudeTokenLoanTable.lenderUserId, lenderUserId),
          ),
        )
        .returning({ claudeTokenId: claudeTokenLoanTable.claudeTokenId });
      if (loans.length > 0) {
        await tx
          .insert(claudeTokenLoanTable)
          .values(
            loans.map((loan) => ({ ...loan, agentProfileId, lenderUserId })),
          );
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
    workspaceId: string;
  }): Promise<Map<string, LentProfile[]>> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({
          claudeTokenId: claudeTokenLoanTable.claudeTokenId,
          agentProfileId: claudeTokenLoanTable.agentProfileId,
          pinned: claudeTokenLoanTable.pinned,
        })
        .from(claudeTokenLoanTable)
        .innerJoin(
          agentProfileTable,
          eq(agentProfileTable.id, claudeTokenLoanTable.agentProfileId),
        )
        .innerJoin(
          workspaceMemberTable,
          and(
            eq(workspaceMemberTable.workspaceId, agentProfileTable.workspaceId),
            eq(workspaceMemberTable.userId, claudeTokenLoanTable.lenderUserId),
          ),
        )
        .where(
          and(
            inArray(claudeTokenLoanTable.claudeTokenId, [
              ...props.claudeTokenIds,
            ]),
            eq(agentProfileTable.workspaceId, props.workspaceId),
          ),
        )
        .orderBy(asc(claudeTokenLoanTable.agentProfileId)),
    );

    const loans = new Map<string, LentProfile[]>();
    for (const { claudeTokenId, ...loan } of rows) {
      loans.set(claudeTokenId, [...(loans.get(claudeTokenId) ?? []), loan]);
    }
    return loans;
  }

  /** Holds the lender's membership to the end of the transaction, so a lender who is leaving has their new loans taken back with the others. */
  private async lockLender(
    transaction: Transaction,
    replacement: LoanReplacement,
  ): Promise<void> {
    await transaction
      .select({ userId: workspaceMemberTable.userId })
      .from(workspaceMemberTable)
      .where(
        and(
          eq(workspaceMemberTable.workspaceId, replacement.workspaceId),
          eq(workspaceMemberTable.userId, replacement.lenderUserId),
        ),
      )
      .for('share');
  }

  /** Hands `withdraw` the tokens lent now that the replacement leaves out, before any token row is held. */
  private async withdrawDropped(
    transaction: Transaction,
    replacement: LoanReplacement,
    withdraw: WithdrawLoans | undefined,
  ): Promise<void> {
    const lent = await transaction
      .select({ claudeTokenId: claudeTokenLoanTable.claudeTokenId })
      .from(claudeTokenLoanTable)
      .where(
        and(
          eq(claudeTokenLoanTable.agentProfileId, replacement.agentProfileId),
          eq(claudeTokenLoanTable.lenderUserId, replacement.lenderUserId),
        ),
      );
    const kept = new Set(replacement.loans.map((loan) => loan.claudeTokenId));
    const dropped = lent
      .map(({ claudeTokenId }) => claudeTokenId)
      .filter((claudeTokenId) => !kept.has(claudeTokenId));
    if (dropped.length > 0) {
      await withdraw?.(transaction, dropped);
    }
  }

  /** Holds the profile's row to the end of the transaction, so two replacements of its loans run one after the other. */
  private async lockProfile(
    transaction: Transaction,
    replacement: LoanReplacement,
  ): Promise<void> {
    const [profile] = await transaction
      .select({ id: agentProfileTable.id })
      .from(agentProfileTable)
      .innerJoin(
        workspaceMemberTable,
        and(
          eq(workspaceMemberTable.workspaceId, agentProfileTable.workspaceId),
          eq(workspaceMemberTable.userId, replacement.lenderUserId),
        ),
      )
      .where(
        and(
          eq(agentProfileTable.id, replacement.agentProfileId),
          eq(agentProfileTable.workspaceId, replacement.workspaceId),
        ),
      )
      .for('no key update', { of: agentProfileTable });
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
          eq(claudeTokenTable.ownerUserId, replacement.lenderUserId),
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
