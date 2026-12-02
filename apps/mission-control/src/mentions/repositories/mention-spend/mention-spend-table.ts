import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';

/**
 * One row per call to the Decisions API that judged a mention, failed attempts included,
 * kept so the classifier's monthly budget can be metered. Cost is integer micro-USD, and the
 * API charges input tokens only. Deleting a person keeps their rows with no owner, so their
 * spend still counts toward the month.
 */
export const mentionSpendTable = pgTable(
  'mention_spend',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => userTable.id, {
      onDelete: 'set null',
    }),
    status: text('status', { enum: ['classified', 'failed'] }).notNull(),
    model: text('model'),
    inputTokens: integer('input_tokens').notNull().default(0),
    cachedInputTokens: integer('cached_input_tokens').notNull().default(0),
    costMicroUsd: bigint('cost_micro_usd', { mode: 'number' })
      .notNull()
      .default(0),
    spentAt: timestamp('spent_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('mention_spend_spent_at_idx').on(table.spentAt),
    check(
      'mention_spend_status_check',
      sql`${table.status} in ('classified', 'failed')`,
    ),
    check(
      'mention_spend_tokens_check',
      sql`${table.inputTokens} >= 0 and ${table.cachedInputTokens} >= 0`,
    ),
    check('mention_spend_cost_check', sql`${table.costMicroUsd} >= 0`),
  ],
);
