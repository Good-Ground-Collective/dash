import {
  bigint,
  doublePrecision,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { agentUsageMeasures } from '#src/agents/definitions/agent-usage-measure/agent-usage-measure.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * Usage a harness reported for a session over OpenTelemetry, one row per series and interval. Rows are deleted per session, `(reported_by, session_id)`, once none of the session's rows has changed for 30 days. Totals are the sum of a session's rows: delta points have distinct interval starts and add up, cumulative points share one and the later reading replaces the earlier.
 *
 * Keyed by the reporting principal and the session id, with no foreign key to `agent_session`, so usage that arrives before the session's first heartbeat is kept and joins when the session appears. `reported_by` cascades from `user` and cannot be set null as `agent_heartbeat`'s is, because it is part of the primary key: usage that no principal owns could not be told apart from another's, and no session list can reach it.
 */
export const agentSessionUsageTable = pgTable(
  'agent_session_usage',
  {
    reportedBy: uuid('reported_by')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    sessionId: text('session_id').notNull(),
    measure: text('measure', { enum: agentUsageMeasures }).notNull(),
    model: text('model').notNull().default(''),
    series: text('series').notNull(),
    startTimeUnixNano: bigint('start_time_unix_nano', {
      mode: 'bigint',
    }).notNull(),
    timeUnixNano: bigint('time_unix_nano', { mode: 'bigint' }).notNull(),
    value: doublePrecision('value').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({
      name: 'agent_session_usage_pk',
      columns: [
        table.reportedBy,
        table.sessionId,
        table.measure,
        table.model,
        table.series,
        table.startTimeUnixNano,
      ],
    }),
    index('agent_session_usage_updated_at_idx').on(table.updatedAt),
    index('agent_session_usage_workspace_id_idx').on(table.workspaceId),
    RowPolicies.workspaceRowPolicy('agent_session_usage_workspace'),
  ],
).enableRLS();
