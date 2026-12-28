import {
  type MissionStatus,
  missionScopeKinds,
} from '@good-ground-collective/agentic-communication-standards';
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  foreignKey,
} from 'drizzle-orm/pg-core';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * The latest `mission.status` snapshot for each workspace, repository and scope, so the Objective
 * page can show where a mission stands. Only the newest report by `emitted_at` is kept; history
 * is not. It is deleted with its workspace or the service account that reported it.
 *
 * `message` is the whole envelope. `repository` is `owner/name`, or an empty string when the
 * report named none, so the unique index holds for those too. There is no foreign key to the
 * objectives: they are replaced on every sync and hold tracker ids, so a reader matches the
 * objective by repository and scope when it reads.
 */
export const missionStatusTable = pgTable(
  'mission_status',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    reportedBy: uuid('reported_by').notNull(),
    repository: text('repository').notNull().default(''),
    scopeKind: text('scope_kind', { enum: missionScopeKinds }).notNull(),
    scopeId: text('scope_id').notNull(),
    sessionId: text('session_id').notNull(),
    harness: text('harness').notNull(),
    message: jsonb('message').$type<MissionStatus>().notNull(),
    emittedAt: timestamp('emitted_at', { withTimezone: true }).notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'mission_status_reported_by_workspace_fk',
      columns: [table.reportedBy, table.workspaceId],
      foreignColumns: [
        serviceProfileTable.principalId,
        serviceProfileTable.workspaceId,
      ],
    }).onDelete('cascade'),
    uniqueIndex('mission_status_scope_idx').on(
      table.workspaceId,
      table.repository,
      table.scopeKind,
      table.scopeId,
    ),
    index('mission_status_reported_by_idx').on(table.reportedBy),
    check(
      'mission_status_scope_kind_check',
      sql`${table.scopeKind} in (${sql.join(
        missionScopeKinds.map((kind) => sql.raw(`'${kind}'`)),
        sql`, `,
      )})`,
    ),
    RowPolicies.workspaceRowPolicy('mission_status_workspace'),
  ],
).enableRLS();
