import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * One row per workspace that has saved settings. A `null` column, like a workspace with no row,
 * means the default. Deleting the workspace deletes the row.
 */
export const workspaceSettingTable = pgTable(
  'workspace_setting',
  {
    workspaceId: uuid('workspace_id')
      .primaryKey()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    briefingMonthlyBudgetMicroUsd: bigint('briefing_monthly_budget_micro_usd', {
      mode: 'number',
    }),
    summaryMonthlyBudgetMicroUsd: bigint('summary_monthly_budget_micro_usd', {
      mode: 'number',
    }),
    mentionMonthlyBudgetMicroUsd: bigint('mention_monthly_budget_micro_usd', {
      mode: 'number',
    }),
    reviewPickMonthlyBudgetMicroUsd: bigint(
      'review_pick_monthly_budget_micro_usd',
      { mode: 'number' },
    ),
    briefingModel: text('briefing_model'),
    briefingHours: smallint('briefing_hours').array(),
    timeZone: text('time_zone'),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'workspace_setting_briefing_budget_check',
      sql`${table.briefingMonthlyBudgetMicroUsd} >= 0`,
    ),
    check(
      'workspace_setting_summary_budget_check',
      sql`${table.summaryMonthlyBudgetMicroUsd} >= 0`,
    ),
    check(
      'workspace_setting_mention_budget_check',
      sql`${table.mentionMonthlyBudgetMicroUsd} >= 0`,
    ),
    check(
      'workspace_setting_review_pick_budget_check',
      sql`${table.reviewPickMonthlyBudgetMicroUsd} >= 0`,
    ),
    check(
      'workspace_setting_briefing_hours_check',
      sql`cardinality(${table.briefingHours}) > 0 and array_position(${table.briefingHours}, null) is null and 0 <= all(${table.briefingHours}) and 23 >= all(${table.briefingHours})`,
    ),
    RowPolicies.workspaceRowPolicy('workspace_setting_workspace'),
  ],
).enableRLS();
