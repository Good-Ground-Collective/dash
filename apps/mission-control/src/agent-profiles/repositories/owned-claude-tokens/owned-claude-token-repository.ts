import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import { claudeTokenTable } from '#src/agent-profiles/repositories/claude-tokens/claude-tokens-table.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';
import { workspaceMemberTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const drizzleOwnedClaudeTokenRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

const ownedColumns = {
  ownerUserId: claudeTokenTable.ownerUserId,
  id: claudeTokenTable.id,
  sealedToken: claudeTokenTable.sealedToken,
  brokenAt: claudeTokenTable.brokenAt,
  fiveHourUtilization: claudeTokenTable.fiveHourUtilization,
  fiveHourResetsAt: claudeTokenTable.fiveHourResetsAt,
  rateLimitStatus: claudeTokenTable.rateLimitStatus,
  observedAt: claudeTokenTable.observedAt,
  lastUsedAt: claudeTokenTable.lastUsedAt,
};

/** A token as the person who added it has it. */
export type OwnedClaudeToken = Pick<
  typeof claudeTokenTable.$inferSelect,
  keyof typeof ownedColumns
>;

/** The tokens a run draws on directly from the person who added them, and the note of a token's use. A person has none in a workspace they are not a member of. */
export interface OwnedClaudeTokenRepository {
  /** The owner's tokens, each held to the end of the transaction, so two claims cannot choose from the same standing. */
  holdOwnedBy(props: {
    transaction: Transaction;
    ownerUserId: string;
    workspaceId: string;
  }): Promise<OwnedClaudeToken[]>;
  /** The tokens of any of the owners. Takes no row locks, unlike `holdOwnedBy`. */
  listOwnedBy(props: {
    ownerUserIds: readonly string[];
    workspaceId: string;
  }): Promise<OwnedClaudeToken[]>;
  /** Notes when a run was last given the token, whether its owner's or one on loan. */
  markUsed(props: {
    transaction: Transaction;
    claudeTokenId: string;
    at: Date;
  }): Promise<void>;
}

export class DrizzleOwnedClaudeTokenRepository implements OwnedClaudeTokenRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleOwnedClaudeTokenRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleOwnedClaudeTokenRepositoryPropsSchema.parse(props).database;
  }

  async holdOwnedBy(props: {
    transaction: Transaction;
    ownerUserId: string;
    workspaceId: string;
  }): Promise<OwnedClaudeToken[]> {
    return props.transaction
      .select(ownedColumns)
      .from(claudeTokenTable)
      .innerJoin(
        workspaceMemberTable,
        DrizzleOwnedClaudeTokenRepository.ownerBelongs(props.workspaceId),
      )
      .where(eq(claudeTokenTable.ownerUserId, props.ownerUserId))
      .orderBy(asc(claudeTokenTable.id))
      .for('no key update', { of: claudeTokenTable });
  }

  async listOwnedBy(props: {
    ownerUserIds: readonly string[];
    workspaceId: string;
  }): Promise<OwnedClaudeToken[]> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select(ownedColumns)
        .from(claudeTokenTable)
        .innerJoin(
          workspaceMemberTable,
          DrizzleOwnedClaudeTokenRepository.ownerBelongs(props.workspaceId),
        )
        .where(inArray(claudeTokenTable.ownerUserId, [...props.ownerUserIds])),
    );
  }

  async markUsed(props: {
    transaction: Transaction;
    claudeTokenId: string;
    at: Date;
  }): Promise<void> {
    await props.transaction
      .update(claudeTokenTable)
      .set({ lastUsedAt: props.at })
      .where(eq(claudeTokenTable.id, props.claudeTokenId));
  }

  /** Joins a token's owner to their membership of the workspace, without which the token can't be used there. */
  private static ownerBelongs(workspaceId: string) {
    return and(
      eq(workspaceMemberTable.workspaceId, workspaceId),
      eq(workspaceMemberTable.userId, claudeTokenTable.ownerUserId),
    );
  }
}
