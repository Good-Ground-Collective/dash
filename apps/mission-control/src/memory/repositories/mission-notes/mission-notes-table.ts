import {
  missionNoteKinds,
  missionScopeKinds,
  type MissionNoteAuthor,
} from '@good-ground-collective/agentic-communication-standards';
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  foreignKey,
  unique,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { MissionNoteFields } from '#src/memory/contracts/mission-note.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * The notes kept for each epic and initiative: decisions, problems, observations and handoffs.
 * They belong to `workspace_id` and are deleted with it. `owner_user_id` is whose key or answer
 * wrote the note, and is null once that person is removed. Notes stay when the key that wrote them
 * is deleted. `id` is the envelope id of an agent's note.
 *
 * `repository`, `scope_kind` and `scope_id` are the key of the epic or initiative, with an empty
 * repository when there is none. There is no foreign key to the objectives: they are replaced on
 * every sync and hold tracker ids, so a reader matches the objective by that key when it reads.
 * `replaced_by` is the note that took the place of this one. A scope has one current handoff, and
 * `question_id` with `question_index` is unique when set. `written_at` is the agent's clock and
 * `received_at` is when Mission Control took the note in.
 */
export const missionNoteTable = pgTable(
  'mission_note',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    ownerUserId: uuid('owner_user_id').references(() => userTable.id, {
      onDelete: 'set null',
    }),
    reportedBy: uuid('reported_by'),
    repository: text('repository').notNull().default(''),
    scopeKind: text('scope_kind', { enum: missionScopeKinds }).notNull(),
    scopeId: text('scope_id').notNull(),
    ticketRef: text('ticket_ref'),
    kind: text('kind', { enum: missionNoteKinds }).notNull(),
    fields: jsonb('fields').$type<MissionNoteFields>().notNull(),
    author: jsonb('author').$type<MissionNoteAuthor>().notNull(),
    replacedBy: uuid('replaced_by'),
    questionId: uuid('question_id'),
    questionIndex: integer('question_index'),
    writtenAt: timestamp('written_at', { withTimezone: true }).notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    editedAt: timestamp('edited_at', { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: 'mission_note_reported_by_workspace_fk',
      columns: [table.reportedBy, table.workspaceId],
      foreignColumns: [
        serviceProfileTable.principalId,
        serviceProfileTable.workspaceId,
      ],
    }).onDelete('set null'),
    foreignKey({
      name: 'mission_note_replaced_by_workspace_fk',
      columns: [table.replacedBy, table.workspaceId],
      foreignColumns: [table.id, table.workspaceId],
    }).onDelete('set null'),
    unique('mission_note_id_workspace_id_unique').on(
      table.id,
      table.workspaceId,
    ),
    index('mission_note_scope_idx').on(
      table.workspaceId,
      table.repository,
      table.scopeKind,
      table.scopeId,
    ),
    uniqueIndex('mission_note_current_handoff_idx')
      .on(table.workspaceId, table.repository, table.scopeKind, table.scopeId)
      .where(sql`${table.kind} = 'handoff' and ${table.replacedBy} is null`),
    uniqueIndex('mission_note_question_idx')
      .on(table.questionId, table.questionIndex)
      .where(sql`${table.questionId} is not null`),
    index('mission_note_reported_by_idx').on(table.reportedBy),
    check(
      'mission_note_scope_kind_check',
      sql`${table.scopeKind} in (${sql.join(
        missionScopeKinds.map((kind) => sql.raw(`'${kind}'`)),
        sql`, `,
      )})`,
    ),
    check(
      'mission_note_kind_check',
      sql`${table.kind} in (${sql.join(
        missionNoteKinds.map((kind) => sql.raw(`'${kind}'`)),
        sql`, `,
      )})`,
    ),
    RowPolicies.workspaceRowPolicy('mission_note_workspace'),
  ],
).enableRLS();
