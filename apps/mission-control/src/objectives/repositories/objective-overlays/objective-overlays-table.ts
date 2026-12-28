import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * What a workspace keeps in Dash beside its trackers: parking, manual progress, and the
 * priority or due date a tracker lacks. Every member sees and edits the same one, and
 * `updatedBy` is who last did. Keyed on the tracker's node id and never touched by a sync, so
 * it outlives re-reads and even a reconnect.
 */
export const objectiveOverlayTable = pgTable(
  'objective_overlay',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    updatedBy: uuid('updated_by').references(() => userTable.id, {
      onDelete: 'set null',
    }),
    nodeId: text('node_id').notNull(),
    parked: boolean('parked').notNull().default(false),
    manualProgress: integer('manual_progress'),
    priority: text('priority', { enum: ['P1', 'P2', 'P3'] }),
    dueDate: date('due_date', { mode: 'string' }),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.nodeId] }),
    check(
      'objective_overlay_manual_progress_check',
      sql`${table.manualProgress} between 0 and 100`,
    ),
    check(
      'objective_overlay_priority_check',
      sql`${table.priority} in ('P1', 'P2', 'P3')`,
    ),
    RowPolicies.workspaceRowPolicy('objective_overlay_workspace'),
  ],
).enableRLS();

/**
 * An overlay whose node no longer appears in the trackers, with the title and link it last
 * had. A kept orphan is a deliberate choice and is never removed by the sweep.
 */
export const objectiveOverlayOrphanTable = pgTable(
  'objective_overlay_orphan',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    updatedBy: uuid('updated_by').references(() => userTable.id, {
      onDelete: 'set null',
    }),
    nodeId: text('node_id').notNull(),
    kind: text('kind', { enum: ['initiative', 'epic'] }),
    title: text('title'),
    url: text('url'),
    orphanedAt: timestamp('orphaned_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    keptAt: timestamp('kept_at', { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.nodeId] }),
    check(
      'objective_overlay_orphan_kind_check',
      sql`${table.kind} is null or ${table.kind} in ('initiative', 'epic')`,
    ),
    RowPolicies.workspaceRowPolicy('objective_overlay_orphan_workspace'),
  ],
).enableRLS();
