import { and, asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import { ClaudeTokenStoreWriteError } from '#src/agent-profiles/errors.ts';
import { claudeTokenTable } from '#src/agent-profiles/repositories/claude-tokens/claude-tokens-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleClaudeTokenRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export type StoredClaudeToken = typeof claudeTokenTable.$inferSelect;

/** Names one of a person's tokens. Another person's token is never matched. */
export interface ClaudeTokenKey {
  ownerUserId: string;
  id: string;
}

/** A token's value as it is stored: sealed, with the four characters its owner knows it by. */
export interface SealedClaudeTokenValue {
  sealedToken: string;
  lastFour: string;
}

export interface ClaudeTokenRepository {
  /** The owner's tokens, oldest first. */
  list(props: { ownerUserId: string }): Promise<StoredClaudeToken[]>;
  get(key: ClaudeTokenKey): Promise<StoredClaudeToken | null>;
  /** The token whoever owns it, for a run that was already given it. */
  find(props: { id: string }): Promise<StoredClaudeToken | null>;
  create(
    props: ClaudeTokenKey & SealedClaudeTokenValue & { label: string },
  ): Promise<StoredClaudeToken>;
  /** Answers `null` for no such token. */
  rename(
    props: ClaudeTokenKey & { label: string },
  ): Promise<StoredClaudeToken | null>;
  /** Replaces the value, after which the token is no longer broken. Answers `null` for no such token. */
  replaceValue(
    props: ClaudeTokenKey & SealedClaudeTokenValue,
  ): Promise<StoredClaudeToken | null>;
  /** Removes the token and every loan of it. False for no such token. */
  remove(key: ClaudeTokenKey): Promise<boolean>;
}

export class DrizzleClaudeTokenRepository implements ClaudeTokenRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleClaudeTokenRepositoryPropsSchema>) {
    this.database =
      drizzleClaudeTokenRepositoryPropsSchema.parse(props).database;
  }

  async list(props: { ownerUserId: string }): Promise<StoredClaudeToken[]> {
    return this.database.orm
      .select()
      .from(claudeTokenTable)
      .where(eq(claudeTokenTable.ownerUserId, props.ownerUserId))
      .orderBy(asc(claudeTokenTable.createdAt), asc(claudeTokenTable.id));
  }

  async get(key: ClaudeTokenKey): Promise<StoredClaudeToken | null> {
    const [row] = await this.database.orm
      .select()
      .from(claudeTokenTable)
      .where(this.matching(key));
    return row ?? null;
  }

  async find(props: { id: string }): Promise<StoredClaudeToken | null> {
    const [row] = await this.database.orm
      .select()
      .from(claudeTokenTable)
      .where(eq(claudeTokenTable.id, props.id));
    return row ?? null;
  }

  async create(
    props: ClaudeTokenKey & SealedClaudeTokenValue & { label: string },
  ): Promise<StoredClaudeToken> {
    const [row] = await this.database.orm
      .insert(claudeTokenTable)
      .values(props)
      .returning();
    if (row === undefined) {
      throw new ClaudeTokenStoreWriteError();
    }
    return row;
  }

  async rename(
    props: ClaudeTokenKey & { label: string },
  ): Promise<StoredClaudeToken | null> {
    const [row] = await this.database.orm
      .update(claudeTokenTable)
      .set({ label: props.label, updatedAt: sql`now()` })
      .where(this.matching(props))
      .returning();
    return row ?? null;
  }

  async replaceValue(
    props: ClaudeTokenKey & SealedClaudeTokenValue,
  ): Promise<StoredClaudeToken | null> {
    const [row] = await this.database.orm
      .update(claudeTokenTable)
      .set({
        sealedToken: props.sealedToken,
        lastFour: props.lastFour,
        brokenAt: null,
        brokenReason: null,
        updatedAt: sql`now()`,
      })
      .where(this.matching(props))
      .returning();
    return row ?? null;
  }

  async remove(key: ClaudeTokenKey): Promise<boolean> {
    const removed = await this.database.orm
      .delete(claudeTokenTable)
      .where(this.matching(key))
      .returning({ id: claudeTokenTable.id });
    return removed.length > 0;
  }

  private matching(key: ClaudeTokenKey) {
    return and(
      eq(claudeTokenTable.id, key.id),
      eq(claudeTokenTable.ownerUserId, key.ownerUserId),
    );
  }
}
