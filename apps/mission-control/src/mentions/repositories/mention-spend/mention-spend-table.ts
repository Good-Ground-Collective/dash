import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { mentionTable } from '#src/mentions/repositories/mentions/mentions-table.ts';

/**
 * One row per call to the Decisions API that judged a mention, failed attempts included,
 * kept so the classifier's monthly budget can be metered. Cost is integer micro-USD, and the
 * API charges input tokens only. Deleting a person keeps their rows with no owner, so their
 * spend still counts toward the month, and so does that of a mention that is forgotten. `mention_id` names the mention a call judged, and a judgment settled twice at the same moment, as a replayed durable step does, is metered once.
 */
export const mentionSpendTable = pgTable(
  'mention_spend',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => userTable.id, {
      onDelete: 'set null',
    }),
    mentionId: uuid('mention_id').references(() => mentionTable.id, {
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
    uniqueIndex('mention_spend_mention_spent_at_idx').on(
      table.mentionId,
      table.spentAt,
    ),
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
