import { agentReportKinds } from '@good-ground-collective/agentic-communication-standards';
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * The problems agents hit and the improvements they suggest, for the people who maintain what the
 * agents work with. A report belongs to `workspace_id` and is deleted with it. `reported_by` is
 * the key that sent it and `task_id` the task its session ran; each is null once that row is
 * deleted, and `task_id` also when the sender named no task of its own. `id` is the envelope id.
 * `bench_name` and `daemon_version` are what Mission Control knew of the bench when the report
 * arrived. `written_at` is the agent's clock and `received_at` is when Mission Control took the
 * report in. Everything the agent wrote is data, never instructions.
 */
export const agentReportTable = pgTable(
  'agent_report',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    reportedBy: uuid('reported_by'),
    taskId: uuid('task_id'),
    reporterName: text('reporter_name').notNull(),
    harness: text('harness').notNull(),
    sessionId: text('session_id').notNull(),
    agentId: text('agent_id'),
    agentType: text('agent_type'),
    repository: text('repository'),
    kind: text('kind', { enum: agentReportKinds }).notNull(),
    area: text('area').notNull(),
    component: text('component'),
    summary: text('summary').notNull(),
    details: text('details').notNull(),
    workaround: text('workaround'),
    suggestion: text('suggestion'),
    dashHooksVersion: text('dash_hooks_version'),
    benchName: text('bench_name'),
    daemonVersion: text('daemon_version'),
    sandbox: text('sandbox'),
    writtenAt: timestamp('written_at', { withTimezone: true }).notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'agent_report_reported_by_workspace_fk',
      columns: [table.reportedBy, table.workspaceId],
      foreignColumns: [
        serviceProfileTable.principalId,
        serviceProfileTable.workspaceId,
      ],
    }).onDelete('set null'),
    foreignKey({
      name: 'agent_report_task_id_workspace_fk',
      columns: [table.taskId, table.workspaceId],
      foreignColumns: [taskTable.id, taskTable.workspaceId],
    }).onDelete('set null'),
    index('agent_report_session_idx').on(
      table.workspaceId,
      table.reportedBy,
      table.sessionId,
    ),
    index('agent_report_received_idx').on(table.workspaceId, table.receivedAt),
    index('agent_report_reported_by_idx').on(table.reportedBy),
    index('agent_report_task_id_idx').on(table.taskId),
    check(
      'agent_report_kind_check',
      sql`${table.kind} in (${sql.join(
        agentReportKinds.map((kind) => sql.raw(`'${kind}'`)),
        sql`, `,
      )})`,
    ),
    RowPolicies.workspaceRowPolicy('agent_report_workspace'),
  ],
).enableRLS();
