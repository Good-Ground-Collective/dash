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

/**
 * One row per call that picked the lines of a pull request worth reading, failed attempts
 * included, kept so the picks' monthly budget can be metered. Cost is integer micro-USD.
 * Deleting a person keeps their rows with no owner, so their spend still counts toward the
 * month. A call settled twice at the same moment for the same head commit, as a replayed
 * durable step does, is metered once.
 */
export const reviewPickSpendTable = pgTable(
  'review_pick_spend',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => userTable.id, {
      onDelete: 'set null',
    }),
    pullRequestNodeId: text('pull_request_node_id').notNull(),
    headSha: text('head_sha').notNull(),
    model: text('model'),
    inputTokens: integer('input_tokens').notNull().default(0),
    cachedInputTokens: integer('cached_input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    reasoningTokens: integer('reasoning_tokens').notNull().default(0),
    costMicroUsd: bigint('cost_micro_usd', { mode: 'number' })
      .notNull()
      .default(0),
    spentAt: timestamp('spent_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('review_pick_spend_spent_at_idx').on(table.spentAt),
    uniqueIndex('review_pick_spend_pull_request_head_spent_at_idx').on(
      table.pullRequestNodeId,
      table.headSha,
      table.spentAt,
    ),
    check(
      'review_pick_spend_tokens_check',
      sql`${table.inputTokens} >= 0 and ${table.cachedInputTokens} >= 0 and ${table.outputTokens} >= 0 and ${table.reasoningTokens} >= 0`,
    ),
    check('review_pick_spend_cost_check', sql`${table.costMicroUsd} >= 0`),
  ],
);
