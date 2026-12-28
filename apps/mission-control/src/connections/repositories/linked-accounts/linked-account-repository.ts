import type { ConnectedAccount } from '@dash/integrations-core';
import { and, eq } from 'drizzle-orm';

import { DrizzlePersonImageRepository } from '#src/auth/repositories/person-images/person-image-repository.ts';
import { ProviderPhotos } from '#src/connections/definitions/provider-photos/provider-photos.ts';
import { linkedAccountTable } from '#src/connections/repositories/linked-accounts/linked-accounts-table.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';

/** A person's provider account and their token, sealed. Expiry times are ISO timestamps, null when the token never expires. */
export interface StoredLinkedAccount {
  userId: string;
  account: ConnectedAccount;
  sealedAccessToken: string;
  accessTokenExpiresAt: string | null;
  sealedRefreshToken: string | null;
  refreshTokenExpiresAt: string | null;
}

export interface LinkedAccountRepository {
  find(props: {
    userId: string;
    provider: string;
  }): Promise<StoredLinkedAccount | null>;
  /** Who, if anyone, has linked this provider account. */
  findOwner(props: {
    provider: string;
    externalId: string;
  }): Promise<string | null>;
  /** Creates or replaces the person's link for the account's provider, and gives them the provider's photo when the provider has one and they have none yet. */
  save(linked: StoredLinkedAccount): Promise<void>;
  /**
   * Stores the tokens a refresh answered, only while the person's link still holds the sealed
   * refresh token `spent`. False, writing nothing, once it was unlinked or linked again.
   */
  refresh(linked: StoredLinkedAccount, spent: string): Promise<boolean>;
  /** Removes the person's link. False when there was none. `withdraw` runs after removing one, in the same transaction. */
  remove(
    key: { userId: string; provider: string },
    withdraw?: (transaction: Transaction) => Promise<void>,
  ): Promise<boolean>;
}

export class DrizzleLinkedAccountRepository implements LinkedAccountRepository {
  private readonly database: Database;

  constructor(props: { database: Database }) {
    this.database = props.database;
  }

  async find(props: {
    userId: string;
    provider: string;
  }): Promise<StoredLinkedAccount | null> {
    const [row] = await this.database.system
      .select()
      .from(linkedAccountTable)
      .where(
        and(
          eq(linkedAccountTable.userId, props.userId),
          eq(linkedAccountTable.provider, props.provider),
        ),
      );
    if (row === undefined) {
      return null;
    }
    return {
      userId: row.userId,
      account: {
        provider: row.provider,
        externalId: row.externalId,
        url: row.url,
        login: row.login,
        kind: 'user',
      },
      sealedAccessToken: row.sealedAccessToken,
      accessTokenExpiresAt: row.accessTokenExpiresAt?.toISOString() ?? null,
      sealedRefreshToken: row.sealedRefreshToken,
      refreshTokenExpiresAt: row.refreshTokenExpiresAt?.toISOString() ?? null,
    };
  }

  async findOwner(props: {
    provider: string;
    externalId: string;
  }): Promise<string | null> {
    const [row] = await this.database.system
      .select({ userId: linkedAccountTable.userId })
      .from(linkedAccountTable)
      .where(
        and(
          eq(linkedAccountTable.provider, props.provider),
          eq(linkedAccountTable.externalId, props.externalId),
        ),
      );
    return row?.userId ?? null;
  }

  async save(linked: StoredLinkedAccount): Promise<void> {
    const columns = {
      externalId: linked.account.externalId,
      login: linked.account.login,
      url: linked.account.url,
      sealedAccessToken: linked.sealedAccessToken,
      accessTokenExpiresAt: this.date(linked.accessTokenExpiresAt),
      sealedRefreshToken: linked.sealedRefreshToken,
      refreshTokenExpiresAt: this.date(linked.refreshTokenExpiresAt),
      updatedAt: new Date(),
    };
    const image = ProviderPhotos.of(linked.account);
    await this.database.system.transaction(async (transaction) => {
      await transaction
        .insert(linkedAccountTable)
        .values({
          ...columns,
          userId: linked.userId,
          provider: linked.account.provider,
        })
        .onConflictDoUpdate({
          target: [linkedAccountTable.userId, linkedAccountTable.provider],
          set: columns,
        });
      if (image !== null) {
        await new DrizzlePersonImageRepository({ executor: transaction }).set({
          userId: linked.userId,
          image,
        });
      }
    });
  }

  async refresh(linked: StoredLinkedAccount, spent: string): Promise<boolean> {
    const updated = await this.database.system
      .update(linkedAccountTable)
      .set({
        sealedAccessToken: linked.sealedAccessToken,
        accessTokenExpiresAt: this.date(linked.accessTokenExpiresAt),
        sealedRefreshToken: linked.sealedRefreshToken,
        refreshTokenExpiresAt: this.date(linked.refreshTokenExpiresAt),
        updatedAt: new Date(),
      })
      .where(
        and(
          this.matching({
            userId: linked.userId,
            provider: linked.account.provider,
          }),
          eq(linkedAccountTable.sealedRefreshToken, spent),
        ),
      )
      .returning({ userId: linkedAccountTable.userId });
    return updated.length > 0;
  }

  async remove(
    key: { userId: string; provider: string },
    withdraw?: (transaction: Transaction) => Promise<void>,
  ): Promise<boolean> {
    return this.database.system.transaction(async (transaction) => {
      const removed = await transaction
        .delete(linkedAccountTable)
        .where(this.matching(key))
        .returning({ userId: linkedAccountTable.userId });
      if (removed.length === 0) {
        return false;
      }
      await withdraw?.(transaction);
      return true;
    });
  }

  private matching(key: { userId: string; provider: string }) {
    return and(
      eq(linkedAccountTable.userId, key.userId),
      eq(linkedAccountTable.provider, key.provider),
    );
  }

  private date(value: string | null): Date | null {
    return value === null ? null : new Date(value);
  }
}
