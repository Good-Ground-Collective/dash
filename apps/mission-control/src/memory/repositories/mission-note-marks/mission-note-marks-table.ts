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

/**
 * What the owner and the mission have each done with the notes of one epic or initiative last:
 * when the mission resumed in a new session, and when the owner saw the notes on the objective
 * page. A note is new when Mission Control received it at or after the resume and after the owner last saw them.
 * They are deleted with the person who owns them. The scope key is filed as it is for the notes
 * themselves, with no link to the objectives.
 */
export const missionNoteMarkTable = pgTable(
  'mission_note_mark',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    repository: text('repository').notNull().default(''),
    scopeKind: text('scope_kind', { enum: missionScopeKinds }).notNull(),
    scopeId: text('scope_id').notNull(),
    resumedAt: timestamp('resumed_at', { withTimezone: true }),
    seenAt: timestamp('seen_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('mission_note_mark_scope_idx').on(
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
  ],
);
