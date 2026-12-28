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

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * When each person last saw the notes of one of a workspace's epics or initiatives on the objective
 * page. A note is new to them when Mission Control received it at or after the mission's last
 * resume and after they last saw the notes. They are deleted with the person or the workspace. The
 * scope key is filed as it is for the notes themselves, with no link to the objectives.
 */
export const missionNoteMarkTable = pgTable(
  'mission_note_mark',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    repository: text('repository').notNull().default(''),
    scopeKind: text('scope_kind', { enum: missionScopeKinds }).notNull(),
    scopeId: text('scope_id').notNull(),
    seenAt: timestamp('seen_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex('mission_note_mark_scope_idx').on(
      table.workspaceId,
      table.ownerUserId,
      table.repository,
      table.scopeKind,
      table.scopeId,
    ),
    check(
      'mission_note_mark_scope_kind_check',
      sql`${table.scopeKind} in (${sql.join(
        missionScopeKinds.map((kind) => sql.raw(`'${kind}'`)),
        sql`, `,
      )})`,
    ),
    RowPolicies.workspaceRowPolicy('mission_note_mark_workspace'),
  ],
).enableRLS();
