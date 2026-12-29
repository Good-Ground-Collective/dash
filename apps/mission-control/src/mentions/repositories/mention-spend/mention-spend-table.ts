import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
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
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * One row per call to the Decisions API that judged a mention, failed attempts included,
 * kept so the classifier's monthly budget can be metered. Cost is integer micro-USD, and the
 * API charges input tokens only. `workspace_id` is the judged mention's workspace, and deleting
 * it deletes the rows. Deleting a person keeps their rows with no owner, so their spend still
 * counts toward the month, and so does that of a mention that is forgotten, which empties
 * `mention_id` alone. A judgment settled twice at the same moment, as a replayed durable step
 * does, is metered once.
 */
export const mentionSpendTable = pgTable(
  'mention_spend',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => userTable.id, {
      onDelete: 'set null',
    }),
    mentionId: uuid('mention_id'),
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
    foreignKey({
      name: 'mention_spend_mention_workspace_fk',
      columns: [table.mentionId, table.workspaceId],
      foreignColumns: [mentionTable.id, mentionTable.workspaceId],
    }).onDelete('set null'),
    index('mention_spend_spent_at_idx').on(table.spentAt),
    index('mention_spend_workspace_id_spent_at_idx').on(
      table.workspaceId,
      table.spentAt,
    ),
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
    RowPolicies.workspaceRowPolicy('mention_spend_workspace'),
  ],
).enableRLS();
