import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * A provider account Dash reads. `owned` connections are installations of the provider's app,
 * read with the app's credentials. `guest` connections will be personal tokens.
 */
export const connectionTable = pgTable(
  'connection',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    kind: text('kind', { enum: ['owned', 'guest'] }).notNull(),
    installationId: text('installation_id'),
    accountExternalId: text('account_external_id').notNull(),
    accountLogin: text('account_login').notNull(),
    accountKind: text('account_kind', {
      enum: ['organization', 'user'],
    }).notNull(),
    accountUrl: text('account_url').notNull(),
    settingsUrl: text('settings_url'),
    repositorySelection: text('repository_selection', {
      enum: ['all', 'selected'],
    }),
    suspended: boolean('suspended').notNull().default(false),
    connectedBy: uuid('connected_by').references(() => userTable.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('connection_provider_installation_id_idx').on(
      table.provider,
      table.installationId,
    ),
    index('connection_workspace_id_idx').on(table.workspaceId),
    unique('connection_id_workspace_id_unique').on(table.id, table.workspaceId),
    check('connection_kind_check', sql`${table.kind} in ('owned', 'guest')`),
    check(
      'connection_owned_installation_check',
      sql`${table.kind} <> 'owned' or (${table.installationId} is not null and ${table.settingsUrl} is not null and ${table.repositorySelection} is not null)`,
    ),
    RowPolicies.workspaceRowPolicy('connection_workspace'),
  ],
).enableRLS();

/** The repositories a connection covers, replaced whenever the installation is read again. */
export const connectionRepositoryTable = pgTable(
  'connection_repository',
  {
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    externalId: text('external_id').notNull(),
    fullName: text('full_name').notNull(),
    url: text('url').notNull(),
    defaultBranch: text('default_branch').notNull(),
    archived: boolean('archived').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.connectionId, table.externalId] }),
    RowPolicies.inheritedRowPolicy('connection_repository_workspace', {
      through: table.connectionId,
      parent: connectionTable,
      parentKey: connectionTable.id,
    }),
  ],
).enableRLS();
