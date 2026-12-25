import { sql } from 'drizzle-orm';
import {
  check,
  pgTable,
  real,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { rateLimitStatuses } from '#src/agent-profiles/contracts/claude-tokens.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';

/**
 * One row per Claude Code token an engineer has added. The value is sealed and bound to the row's id, so the id is chosen before the row is written, and only its last four characters are kept in the clear. The five-hour and rate-limit columns hold the latest reading a run reported; after a rejection by another limit, the reset column holds that limit's reset.
 */
export const claudeTokenTable = pgTable(
  'claude_token',
  {
    id: uuid('id').primaryKey(),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    sealedToken: text('sealed_token').notNull(),
    lastFour: text('last_four').notNull(),
    brokenAt: timestamp('broken_at', { withTimezone: true }),
    brokenReason: text('broken_reason'),
    /** When the owner last added the token again, or null while it holds its first value. */
    valueReplacedAt: timestamp('value_replaced_at', { withTimezone: true }),
    fiveHourUtilization: real('five_hour_utilization'),
    /** When the five-hour window resets, or after a rejection by another limit, when that limit does. */
    fiveHourResetsAt: timestamp('five_hour_resets_at', { withTimezone: true }),
    rateLimitStatus: text('rate_limit_status', {
      enum: rateLimitStatuses,
    }),
    observedAt: timestamp('observed_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique('claude_token_id_owner_user_id_unique').on(
      table.id,
      table.ownerUserId,
    ),
    check(
      'claude_token_five_hour_utilization_check',
      sql`${table.fiveHourUtilization} between 0 and 1`,
    ),
  ],
);
