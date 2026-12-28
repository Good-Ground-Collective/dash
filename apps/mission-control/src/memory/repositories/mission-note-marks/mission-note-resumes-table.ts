import { missionScopeKinds } from '@good-ground-collective/agentic-communication-standards';
import { sql } from 'drizzle-orm';
import {
  check,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * When a workspace's mission over one epic or initiative last resumed in a new session, which marks
 * the notes received since as new to every member. Deleted with the workspace. The scope key is
 * filed as it is for the notes themselves.
 */
export const missionNoteResumeTable = pgTable(
  'mission_note_resume',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    repository: text('repository').notNull().default(''),
    scopeKind: text('scope_kind', { enum: missionScopeKinds }).notNull(),
    scopeId: text('scope_id').notNull(),
    resumedAt: timestamp('resumed_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex('mission_note_resume_scope_idx').on(
      table.workspaceId,
      table.repository,
      table.scopeKind,
      table.scopeId,
    ),
    check(
      'mission_note_resume_scope_kind_check',
      sql`${table.scopeKind} in (${sql.join(
        missionScopeKinds.map((kind) => sql.raw(`'${kind}'`)),
        sql`, `,
      )})`,
    ),
    RowPolicies.workspaceRowPolicy('mission_note_resume_workspace'),
  ],
).enableRLS();
