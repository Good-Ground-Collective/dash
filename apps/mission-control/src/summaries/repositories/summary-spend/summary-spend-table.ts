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
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * One row per session summary that called the model, failed attempts included, kept so the
 * summaries' monthly budget can be metered. Cost is integer micro-USD. `workspace_id` is the
 * summarised session's workspace, and deleting it deletes the rows. Deleting a person keeps
 * their rows with no owner, so their spend still counts toward the month.
 */
export const agentSummarySpendTable = pgTable(
  'agent_summary_spend',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => userTable.id, {
      onDelete: 'set null',
    }),
    status: text('status', { enum: ['written', 'failed'] }).notNull(),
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
    index('agent_summary_spend_spent_at_idx').on(table.spentAt),
    index('agent_summary_spend_workspace_id_spent_at_idx').on(
      table.workspaceId,
      table.spentAt,
    ),
    check(
      'agent_summary_spend_status_check',
      sql`${table.status} in ('written', 'failed')`,
    ),
    check(
      'agent_summary_spend_tokens_check',
      sql`${table.inputTokens} >= 0 and ${table.cachedInputTokens} >= 0 and ${table.outputTokens} >= 0 and ${table.reasoningTokens} >= 0`,
    ),
    check('agent_summary_spend_cost_check', sql`${table.costMicroUsd} >= 0`),
    RowPolicies.workspaceRowPolicy('agent_summary_spend_workspace'),
  ],
).enableRLS();
