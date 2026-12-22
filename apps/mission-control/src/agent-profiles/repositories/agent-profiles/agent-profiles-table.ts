import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';

/**
 * One row per agent a person has set up: its name, the persona added to its system prompt and the plugins it runs with. A person holds each name once, whatever its letter case. An owner archives a profile rather than deleting it, and `archived_at` says when. It is deleted only with its owner.
 */
export const agentProfileTable = pgTable(
  'agent_profile',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    persona: text('persona').notNull().default(''),
    personaEnabled: boolean('persona_enabled').notNull().default(true),
    plugins: text('plugins').array().notNull().default([]),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('agent_profile_owner_name_unique').on(
      table.ownerUserId,
      sql`lower(${table.name})`,
    ),
    check(
      'agent_profile_persona_length_check',
      sql`char_length(${table.persona}) <= 8000`,
    ),
  ],
);
