import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * The classic token a person gave to read one GitHub organization as a guest. One per
 * `guest` connection of the `github` provider, sealed with the GitHub guest token secret,
 * and deleted with the connection.
 *
 * A person stores an organization once in each workspace; `workspaceId` repeats the
 * connection's workspace so the database can enforce that. `connectedBy` is who added the
 * token, and their account can't be deleted while it exists. `lastFour` is what the web may show of the token; the token itself never leaves
 * Mission Control. `expiresAt` is when GitHub stops accepting it, null for a token that never
 * expires.
 *
 * `reviewAccess` is what Dash learned of whether the token may post pull request reviews, and
 * `reviewAccessCheckedAt` when it learned it. Null means not learned yet: GitHub offers no way
 * to read a token's permissions short of trying one.
 */
export const connectionGithubGuestCredentialTable = pgTable(
  'connection_github_guest_credential',
  {
    connectionId: uuid('connection_id').primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    connectedBy: uuid('connected_by')
      .notNull()
      .references(() => userTable.id, { onDelete: 'restrict' }),
    organization: text('organization').notNull(),
    viewerLogin: text('viewer_login').notNull(),
    sealedToken: text('sealed_token').notNull(),
    lastFour: text('last_four').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    reviewAccess: text('review_access'),
    reviewAccessCheckedAt: timestamp('review_access_checked_at', {
      withTimezone: true,
    }),
    checkedAt: timestamp('checked_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({
      name: 'connection_github_guest_credential_connection_workspace_fk',
      columns: [table.connectionId, table.workspaceId],
      foreignColumns: [connectionTable.id, connectionTable.workspaceId],
    }).onDelete('cascade'),
    uniqueIndex(
      'connection_github_guest_credential_workspace_person_org_idx',
    ).on(table.workspaceId, table.connectedBy, table.organization),
    check(
      'connection_github_guest_credential_review_access_check',
      sql`${table.reviewAccess} is null or ${table.reviewAccess} in ('granted', 'missing')`,
    ),
    RowPolicies.workspaceRowPolicy(
      'connection_github_guest_credential_workspace',
    ),
  ],
).enableRLS();
