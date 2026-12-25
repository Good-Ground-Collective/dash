import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/** A phone signed in to Dash, holding a bearer token whose hash this row keeps. */
export const deviceTokenTable = pgTable(
  'device_token',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    tokenStart: text('token_start').notNull(),
    name: text('name').notNull(),
    platform: text('platform', { enum: ['ios'] }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    activeWorkspaceId: uuid('active_workspace_id').references(
      () => workspaceTable.id,
      { onDelete: 'set null' },
    ),
  },
  (table) => [
    uniqueIndex('device_token_token_hash_idx').on(table.tokenHash),
    index('device_token_user_id_idx').on(table.userId),
    check('device_token_platform_check', sql`${table.platform} in ('ios')`),
  ],
);
