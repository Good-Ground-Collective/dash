import {
  foreignKey,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * Text on GitHub or Jira that names a person and got past the noise rules, kept as written
 * until something decides whether it asks them a question. `workspace_id` is the workspace of
 * the connection that read it. A mention is stored once per workspace, person and provider id,
 * so reading the same comment from a webhook and from a search keeps one row, and reading it
 * in two workspaces keeps one in each. `connection_id` is the connection it was first read
 * through, which is in the same workspace, and the row goes with it.
 * An edit overwrites the text and clears `classified_at`, which the classifier sets once it
 * has judged the text, so the new words are judged again.
 */
export const mentionTable = pgTable(
  'mention',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    connectionId: uuid('connection_id'),
    provider: text('provider').notNull(),
    externalId: text('external_id').notNull(),
    url: text('url').notNull(),
    kind: text('kind', {
      enum: ['description', 'comment', 'review', 'review-request'],
    }).notNull(),
    authorHandle: text('author_handle').notNull(),
    authorName: text('author_name').notNull(),
    authorAccountType: text('author_account_type'),
    text: text('text').notNull(),
    subject: text('subject').notNull(),
    mentionedAt: timestamp('mentioned_at', { withTimezone: true }).notNull(),
    collectedAt: timestamp('collected_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    classifiedAt: timestamp('classified_at', { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: 'mention_connection_workspace_fk',
      columns: [table.connectionId, table.workspaceId],
      foreignColumns: [connectionTable.id, connectionTable.workspaceId],
    }).onDelete('cascade'),
    unique('mention_id_workspace_id_unique').on(table.id, table.workspaceId),
    uniqueIndex('mention_workspace_user_provider_external_id_idx').on(
      table.workspaceId,
      table.userId,
      table.provider,
      table.externalId,
    ),
    index('mention_user_mentioned_at_idx').on(table.userId, table.mentionedAt),
    RowPolicies.workspaceRowPolicy('mention_workspace'),
  ],
).enableRLS();
