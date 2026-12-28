import { sql } from 'drizzle-orm';
import {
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
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import {
  majorBreakOutcomes,
  majorBreakReasons,
} from '#src/github-feed/contracts/major-break-decision/major-break-decision.ts';
import { ConnectionRowPolicies } from '#src/connections/repositories/connections/connection-row-policies.ts';

/**
 * What Dash decided about each workflow failing on a default branch, for the person the
 * connection was read for, so the page that explains Needs you can say why a failing run was
 * or was not raised. A run decided the same way by every read since is one row: `first_decided_at`
 * stays and `decided_at` moves forward. A row is kept for 7 days after the last read that
 * reached it. A decision to raise names the matching rule in `matched_repository` and
 * `matched_pattern`. `in_progress` is about an open break the read showed no finished run for,
 * so it carries the open break's run and no `ran_at`. Rows go with the person or the connection.
 */
export const majorBreakDecisionTable = pgTable(
  'major_break_decision',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    repository: text('repository').notNull(),
    workflow: text('workflow').notNull(),
    branch: text('branch').notNull(),
    runNumber: integer('run_number').notNull(),
    runUrl: text('run_url').notNull(),
    ranAt: timestamp('ran_at', { withTimezone: true }),
    outcome: text('outcome', { enum: majorBreakOutcomes }).notNull(),
    reason: text('reason', { enum: majorBreakReasons }).notNull(),
    matchedRepository: text('matched_repository'),
    matchedPattern: text('matched_pattern'),
    firstDecidedAt: timestamp('first_decided_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    decidedAt: timestamp('decided_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('major_break_decision_run_idx').on(
      table.userId,
      table.connectionId,
      table.repository,
      table.workflow,
      table.runNumber,
      table.reason,
    ),
    index('major_break_decision_decided_idx').on(table.userId, table.decidedAt),
    index('major_break_decision_connection_idx').on(table.connectionId),
    check(
      'major_break_decision_outcome_check',
      sql`(${table.outcome} = 'raised' and ${table.reason} in ('rule', 'repository_watch')) or (${table.outcome} = 'not_raised' and ${table.reason} in ('no_rule', 'repository_ignored', 'too_old', 'already_open', 'in_progress'))`,
    ),
    check(
      'major_break_decision_rule_check',
      sql`(${table.reason} = 'rule') = (${table.matchedRepository} is not null and ${table.matchedPattern} is not null) and (${table.matchedRepository} is null) = (${table.matchedPattern} is null)`,
    ),
    ConnectionRowPolicies.connectionRowPolicy(
      'major_break_decision_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();
