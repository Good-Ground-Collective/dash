import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  unique,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * One row per agent of a workspace: its name, the persona added to its system prompt and the plugins it runs with. `owner_user_id` is who created it. A workspace holds each name once, whatever its letter case. A member archives a profile rather than deleting it, and `archived_at` says when. It is deleted only with its workspace, and its creator’s account can’t be deleted while it exists.
 */
export const agentProfileTable = pgTable(
  'agent_profile',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'restrict' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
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
    unique('agent_profile_id_workspace_id_unique').on(
      table.id,
      table.workspaceId,
    ),
    uniqueIndex('agent_profile_workspace_name_unique').on(
      table.workspaceId,
      sql`lower(${table.name})`,
    ),
    check(
      'agent_profile_persona_length_check',
      sql`char_length(${table.persona}) <= 8000`,
    ),
    RowPolicies.workspaceRowPolicy('agent_profile_workspace'),
  ],
).enableRLS();
