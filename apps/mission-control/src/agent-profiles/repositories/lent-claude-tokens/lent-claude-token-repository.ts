import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import { claudeTokenLoanTable } from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loans-table.ts';
import { claudeTokenTable } from '#src/agent-profiles/repositories/claude-tokens/claude-tokens-table.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';
import { workspaceMemberTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const drizzleLentClaudeTokenRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

const lentColumns = {
  agentProfileId: claudeTokenLoanTable.agentProfileId,
  pinned: claudeTokenLoanTable.pinned,
  id: claudeTokenTable.id,
  label: claudeTokenTable.label,
  sealedToken: claudeTokenTable.sealedToken,
  brokenAt: claudeTokenTable.brokenAt,
  fiveHourUtilization: claudeTokenTable.fiveHourUtilization,
  fiveHourResetsAt: claudeTokenTable.fiveHourResetsAt,
  rateLimitStatus: claudeTokenTable.rateLimitStatus,
  observedAt: claudeTokenTable.observedAt,
  lastUsedAt: claudeTokenTable.lastUsedAt,
};

/** Joins a loan's lender to their membership of the agent's workspace, without which the loan can't be used. */
const lenderStillBelongs = and(
  eq(workspaceMemberTable.workspaceId, agentProfileTable.workspaceId),
  eq(workspaceMemberTable.userId, claudeTokenLoanTable.lenderUserId),
);

/** A token as one agent profile has it on loan. */
export type LentClaudeToken = Pick<
  typeof claudeTokenTable.$inferSelect,
  | 'id'
  | 'label'
  | 'sealedToken'
  | 'brokenAt'
  | 'fiveHourUtilization'
  | 'fiveHourResetsAt'
  | 'rateLimitStatus'
  | 'observedAt'
  | 'lastUsedAt'
> & { agentProfileId: string; pinned: boolean };

export interface LentClaudeTokenRepository {
  /** The tokens `lenderUserId` lent to the profile, none once they have left its workspace, each held to the end of the transaction, so two claims cannot choose from the same standing. A loan taken back while this waited for the token is not answered. */
  holdLentTo(props: {
    transaction: Transaction;
    agentProfileId: string;
    lenderUserId: string;
  }): Promise<LentClaudeToken[]>;
  /** The tokens `lenderUserId` lent to any of the profiles in a workspace they are still in. Takes no row locks, unlike `holdLentTo`. */
  listLentTo(props: {
    workspaceId: string;
    agentProfileIds: readonly string[];
    lenderUserId: string;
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
    transaction: Transaction;
    agentProfileId: string;
    lenderUserId: string;
  }): Promise<LentClaudeToken[]> {
    const lentToProfile = () =>
      props.transaction
        .select(lentColumns)
        .from(claudeTokenLoanTable)
        .innerJoin(
          claudeTokenTable,
          eq(claudeTokenTable.id, claudeTokenLoanTable.claudeTokenId),
        )
        .innerJoin(
          agentProfileTable,
          eq(agentProfileTable.id, claudeTokenLoanTable.agentProfileId),
        )
        .innerJoin(workspaceMemberTable, lenderStillBelongs)
        .where(
          and(
            eq(claudeTokenLoanTable.agentProfileId, props.agentProfileId),
            eq(claudeTokenLoanTable.lenderUserId, props.lenderUserId),
          ),
        )
        .orderBy(asc(claudeTokenTable.id));
    const held = await lentToProfile().for('no key update', {
      of: claudeTokenTable,
    });

    const heldIds = new Set(held.map(({ id }) => id));
    return (await lentToProfile()).filter(({ id }) => heldIds.has(id));
  }

  async listLentTo(props: {
    workspaceId: string;
    agentProfileIds: readonly string[];
    lenderUserId: string;
  }): Promise<LentClaudeToken[]> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select(lentColumns)
        .from(claudeTokenLoanTable)
        .innerJoin(
          claudeTokenTable,
          eq(claudeTokenTable.id, claudeTokenLoanTable.claudeTokenId),
        )
        .innerJoin(
          agentProfileTable,
          eq(agentProfileTable.id, claudeTokenLoanTable.agentProfileId),
        )
        .innerJoin(workspaceMemberTable, lenderStillBelongs)
        .where(
          and(
            inArray(claudeTokenLoanTable.agentProfileId, [
              ...props.agentProfileIds,
            ]),
            eq(claudeTokenLoanTable.lenderUserId, props.lenderUserId),
          ),
        ),
    );
  }
}
