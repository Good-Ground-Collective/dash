import {
  type SitePermission,
  sitePermissionSchema,
} from '@dash/integrations-core';
import { and, asc, eq, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import {
  jiraServiceAccountRefusalSchema,
  type JiraServiceAccountRefusal,
} from '#src/connections/contracts/jira-service-accounts/jira-service-accounts.ts';
import { jiraServiceAccountTable } from '#src/connections/repositories/jira-service-accounts/jira-service-accounts-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** What a full check learns about an account. */
export interface JiraServiceAccountCheck {
  accountId: string;
  accountName: string;
  missingPermissions: SitePermission[];
  checkedAt: Date;
}

export interface NewJiraServiceAccount extends JiraServiceAccountCheck {
  id: string;
  workspaceId: string;
  site: string;
  cloudId: string;
  baseUrl: string;
  clientId: string;
  sealedSecret: string;
  sealedAccessToken: string;
  accessTokenExpiresAt: Date;
  addedBy: string;
}

export interface StoredJiraServiceAccount extends Omit<
  NewJiraServiceAccount,
  'addedBy'
> {
  addedBy: string | null;
  broken: { since: Date; reason: JiraServiceAccountRefusal } | null;
  /** When the account was last tried while broken, null while it works. */
  brokenTriedAt: Date | null;
  createdAt: Date;
}

/** Names one added account, so a write meant for a replaced or removed one changes nothing. */
export interface JiraServiceAccountKey {
  workspaceId: string;
  id: string;
}

export interface JiraServiceAccountRepository {
  find(props: {
    workspaceId: string;
    site: string;
  }): Promise<StoredJiraServiceAccount | null>;
  /** The workspace's accounts, by site address. */
  list(props: { workspaceId: string }): Promise<StoredJiraServiceAccount[]>;
  /** Stores the account as the site's, in place of any other. */
  replace(account: NewJiraServiceAccount): Promise<void>;
  /** Keeps a fresh login. With what a check learned, it keeps that too and clears broken. False when the account is gone. */
  keepLogin(
    props: JiraServiceAccountKey & {
      sealedAccessToken: string;
      accessTokenExpiresAt: Date;
      checked?: JiraServiceAccountCheck;
    },
  ): Promise<boolean>;
  /**
   * Records a try of a broken account at `at`, in one update, unless it was tried after
   * `before`. False then, and when the account is gone or no longer broken.
   */
  claimRetry(
    props: JiraServiceAccountKey & { at: Date; before: Date },
  ): Promise<boolean>;
  /** Also records the account as tried at `at`. An account already broken keeps the time it broke. False when the account is gone. */
  markBroken(
    props: JiraServiceAccountKey & {
      reason: JiraServiceAccountRefusal;
      at: Date;
    },
  ): Promise<boolean>;
  /** False when the workspace keeps none for the site. */
  remove(props: { workspaceId: string; site: string }): Promise<boolean>;
}

const drizzleJiraServiceAccountRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DrizzleJiraServiceAccountRepository implements JiraServiceAccountRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleJiraServiceAccountRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleJiraServiceAccountRepositoryPropsSchema.parse(props).database;
  }

  async find(props: {
    workspaceId: string;
    site: string;
  }): Promise<StoredJiraServiceAccount | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(jiraServiceAccountTable)
        .where(DrizzleJiraServiceAccountRepository.ofSite(props)),
    );
    return row === undefined
      ? null
      : DrizzleJiraServiceAccountRepository.stored(row);
  }

  async list(props: {
    workspaceId: string;
  }): Promise<StoredJiraServiceAccount[]> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(jiraServiceAccountTable)
        .where(eq(jiraServiceAccountTable.workspaceId, props.workspaceId))
        .orderBy(asc(jiraServiceAccountTable.site)),
    );
    return rows.map((row) => DrizzleJiraServiceAccountRepository.stored(row));
  }

  async replace(account: NewJiraServiceAccount): Promise<void> {
    const values = {
      ...account,
      brokenAt: null,
      brokenReason: null,
      brokenTriedAt: null,
      createdAt: new Date(),
    };
    await this.database.inWorkspace(account.workspaceId, (tx) =>
      tx
        .insert(jiraServiceAccountTable)
        .values(values)
        .onConflictDoUpdate({
          target: [
            jiraServiceAccountTable.workspaceId,
            jiraServiceAccountTable.site,
          ],
          set: values,
        }),
    );
  }

  async keepLogin(
    props: JiraServiceAccountKey & {
      sealedAccessToken: string;
      accessTokenExpiresAt: Date;
      checked?: JiraServiceAccountCheck;
    },
  ): Promise<boolean> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .update(jiraServiceAccountTable)
        .set({
          ...props.checked,
          sealedAccessToken: props.sealedAccessToken,
          accessTokenExpiresAt: props.accessTokenExpiresAt,
          ...(props.checked && {
            brokenAt: null,
            brokenReason: null,
            brokenTriedAt: null,
          }),
        })
        .where(DrizzleJiraServiceAccountRepository.named(props))
        .returning({ id: jiraServiceAccountTable.id }),
    );
    return rows.length > 0;
  }

  async claimRetry(
    props: JiraServiceAccountKey & { at: Date; before: Date },
  ): Promise<boolean> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .update(jiraServiceAccountTable)
        .set({ brokenTriedAt: props.at })
        .where(
          and(
            DrizzleJiraServiceAccountRepository.named(props),
            isNotNull(jiraServiceAccountTable.brokenAt),
            or(
              isNull(jiraServiceAccountTable.brokenTriedAt),
              lte(jiraServiceAccountTable.brokenTriedAt, props.before),
            ),
          ),
        )
        .returning({ id: jiraServiceAccountTable.id }),
    );
    return rows.length > 0;
  }

  async markBroken(
    props: JiraServiceAccountKey & {
      reason: JiraServiceAccountRefusal;
      at: Date;
    },
  ): Promise<boolean> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .update(jiraServiceAccountTable)
        .set({
          brokenAt: sql`coalesce(${jiraServiceAccountTable.brokenAt}, ${props.at.toISOString()}::timestamptz)`,
          brokenReason: props.reason,
          brokenTriedAt: props.at,
        })
        .where(DrizzleJiraServiceAccountRepository.named(props))
        .returning({ id: jiraServiceAccountTable.id }),
    );
    return rows.length > 0;
  }

  async remove(props: { workspaceId: string; site: string }): Promise<boolean> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .delete(jiraServiceAccountTable)
        .where(DrizzleJiraServiceAccountRepository.ofSite(props))
        .returning({ id: jiraServiceAccountTable.id }),
    );
    return rows.length > 0;
  }

  private static ofSite(props: { workspaceId: string; site: string }) {
    return and(
      eq(jiraServiceAccountTable.workspaceId, props.workspaceId),
      eq(jiraServiceAccountTable.site, props.site),
    );
  }

  private static named(props: JiraServiceAccountKey) {
    return and(
      eq(jiraServiceAccountTable.workspaceId, props.workspaceId),
      eq(jiraServiceAccountTable.id, props.id),
    );
  }

  private static stored(
    row: typeof jiraServiceAccountTable.$inferSelect,
  ): StoredJiraServiceAccount {
    const { brokenAt, brokenReason, missingPermissions, ...kept } = row;
    return {
      ...kept,
      missingPermissions: z
        .array(sitePermissionSchema)
        .parse(missingPermissions),
      broken:
        brokenAt === null
          ? null
          : {
              since: brokenAt,
              reason: jiraServiceAccountRefusalSchema.parse(brokenReason),
            },
    };
  }
}
