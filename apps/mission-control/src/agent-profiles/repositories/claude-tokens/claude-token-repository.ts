import { and, asc, eq, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { KeptReading } from '#src/agent-profiles/contracts/claude-rate-limit-reading.ts';
import { ClaudeTokenStoreWriteError } from '#src/agent-profiles/errors.ts';
import { claudeTokenTable } from '#src/agent-profiles/repositories/claude-tokens/claude-tokens-table.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';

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
  /** Removes the token and every loan of it. False for no such token. `withdraw` runs first, in the same transaction, only for a token the owner has. */
  remove(
    key: ClaudeTokenKey,
    withdraw?: (transaction: Transaction) => Promise<void>,
  ): Promise<boolean>;
  /** Stores what a run read, unless a reading observed as late or later is held. Answers `null` when nothing changed. */
  recordReading(props: {
    id: string;
    reading: KeptReading;
  }): Promise<StoredClaudeToken | null>;
  /** Notes that the token stopped working for a run claimed at `claimedAt`. Answers `null`, changing nothing, for no such token or one whose value was replaced after that claim. */
  markBroken(props: {
    id: string;
    reason: string;
    at: Date;
    claimedAt: Date;
  }): Promise<StoredClaudeToken | null>;
}

export class DrizzleClaudeTokenRepository implements ClaudeTokenRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleClaudeTokenRepositoryPropsSchema>) {
    this.database =
      drizzleClaudeTokenRepositoryPropsSchema.parse(props).database;
  }

  async list(props: { ownerUserId: string }): Promise<StoredClaudeToken[]> {
    return this.database.system
      .select()
      .from(claudeTokenTable)
      .where(eq(claudeTokenTable.ownerUserId, props.ownerUserId))
      .orderBy(asc(claudeTokenTable.createdAt), asc(claudeTokenTable.id));
  }

  async get(key: ClaudeTokenKey): Promise<StoredClaudeToken | null> {
    const [row] = await this.database.system
      .select()
      .from(claudeTokenTable)
      .where(this.matching(key));
    return row ?? null;
  }

  async find(props: { id: string }): Promise<StoredClaudeToken | null> {
    const [row] = await this.database.system
      .select()
      .from(claudeTokenTable)
      .where(eq(claudeTokenTable.id, props.id));
    return row ?? null;
  }

  async create(
    props: ClaudeTokenKey & SealedClaudeTokenValue & { label: string },
  ): Promise<StoredClaudeToken> {
    const [row] = await this.database.system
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
    const [row] = await this.database.system
      .update(claudeTokenTable)
      .set({ label: props.label, updatedAt: sql`now()` })
      .where(this.matching(props))
      .returning();
    return row ?? null;
  }

  async replaceValue(
    props: ClaudeTokenKey & SealedClaudeTokenValue,
  ): Promise<StoredClaudeToken | null> {
    const [row] = await this.database.system
      .update(claudeTokenTable)
      .set({
        sealedToken: props.sealedToken,
        lastFour: props.lastFour,
        brokenAt: null,
        brokenReason: null,
        valueReplacedAt: new Date(),
        updatedAt: sql`now()`,
      })
      .where(this.matching(props))
      .returning();
    return row ?? null;
  }

  async remove(
    key: ClaudeTokenKey,
    withdraw?: (transaction: Transaction) => Promise<void>,
  ): Promise<boolean> {
    return this.database.system.transaction(async (transaction) => {
      const [owned] = await transaction
        .select({ id: claudeTokenTable.id })
        .from(claudeTokenTable)
        .where(this.matching(key));
      if (owned === undefined) {
        return false;
      }

      await withdraw?.(transaction);
      const removed = await transaction
        .delete(claudeTokenTable)
        .where(this.matching(key))
        .returning({ id: claudeTokenTable.id });
      return removed.length > 0;
    });
  }

  async recordReading(props: {
    id: string;
    reading: KeptReading;
  }): Promise<StoredClaudeToken | null> {
    const [row] = await this.database.system
      .update(claudeTokenTable)
      .set(props.reading)
      .where(
        and(
          eq(claudeTokenTable.id, props.id),
          or(
            isNull(claudeTokenTable.observedAt),
            lt(claudeTokenTable.observedAt, props.reading.observedAt),
          ),
        ),
      )
      .returning();
    return row ?? null;
  }

  async markBroken(props: {
    id: string;
    reason: string;
    at: Date;
    claimedAt: Date;
  }): Promise<StoredClaudeToken | null> {
    const [row] = await this.database.system
      .update(claudeTokenTable)
      .set({
        brokenAt: props.at,
        brokenReason: props.reason,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(claudeTokenTable.id, props.id),
          or(
            isNull(claudeTokenTable.valueReplacedAt),
            lte(claudeTokenTable.valueReplacedAt, props.claimedAt),
          ),
        ),
      )
      .returning();
    return row ?? null;
  }

  private matching(key: ClaudeTokenKey) {
    return and(
      eq(claudeTokenTable.id, key.id),
      eq(claudeTokenTable.ownerUserId, key.ownerUserId),
    );
  }
}
