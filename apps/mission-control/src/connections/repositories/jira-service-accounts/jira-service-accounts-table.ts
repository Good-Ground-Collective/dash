import { sql } from 'drizzle-orm';
import {
  check,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import {
  jiraServiceAccountRefusalSchema,
  type JiraServiceAccountRefusal,
} from '#src/connections/contracts/jira-service-accounts/jira-service-accounts.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * The Atlassian service account a workspace has for one Jira site. It is no person's
 * connection. Its secret and its latest access token are sealed with the Jira token secret.
 * `id` names one added account: replacing the account gives the row a new one. `addedBy` is
 * null once the person who added it is no longer in the workspace. `brokenTriedAt` is when a
 * broken account was last tried, null while it works.
 */
export const jiraServiceAccountTable = pgTable(
  'jira_service_account',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    site: text('site').notNull(),
    cloudId: text('cloud_id').notNull(),
    baseUrl: text('base_url').notNull(),
    clientId: text('client_id').notNull(),
    sealedSecret: text('sealed_secret').notNull(),
    sealedAccessToken: text('sealed_access_token').notNull(),
    accessTokenExpiresAt: timestamp('access_token_expires_at', {
      withTimezone: true,
    }).notNull(),
    accountId: text('account_id').notNull(),
    accountName: text('account_name').notNull(),
    missingPermissions: text('missing_permissions').array().notNull(),
    checkedAt: timestamp('checked_at', { withTimezone: true }).notNull(),
    brokenAt: timestamp('broken_at', { withTimezone: true }),
    brokenReason: text('broken_reason').$type<JiraServiceAccountRefusal>(),
    brokenTriedAt: timestamp('broken_tried_at', { withTimezone: true }),
    addedBy: uuid('added_by').references(() => userTable.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex('jira_service_account_workspace_site_idx').on(
      table.workspaceId,
      table.site,
    ),
    check(
      'jira_service_account_broken_check',
      sql`(${table.brokenAt} IS NULL) = (${table.brokenReason} IS NULL)`,
    ),
    check(
      'jira_service_account_broken_reason_check',
      sql.raw(
        `broken_reason IN (${jiraServiceAccountRefusalSchema.options.map((reason) => `'${reason}'`).join(', ')})`,
      ),
    ),
    RowPolicies.workspaceRowPolicy('jira_service_account_workspace'),
  ],
).enableRLS();
