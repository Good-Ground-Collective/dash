import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/** What a `service` principal is for, which workspace it belongs to and who created it. One row per service principal: a bench (one per machine in a workspace), an agent, or an infrastructure `service` that is neither. It is never both a bench and an agent. */
export const serviceProfileTable = pgTable(
  'service_profile',
  {
    principalId: uuid('principal_id')
      .primaryKey()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'restrict' }),
    benchId: text('bench_id'),
    agentName: text('agent_name'),
    description: text('description').notNull(),
    hue: text('hue').notNull().default('neutral'),
    scopes: text('scopes')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** A bench its pairer keeps to their own work. Every other bench is shared. */
    personal: boolean('personal').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'restrict' }),
  },
  (table) => [
    unique('service_profile_principal_id_workspace_id_unique').on(
      table.principalId,
      table.workspaceId,
    ),
    index('service_profile_owner_user_id_idx').on(table.ownerUserId),
    uniqueIndex('service_profile_workspace_bench_id_idx').on(
      table.workspaceId,
      table.benchId,
    ),
    uniqueIndex('service_profile_workspace_agent_name_idx').on(
      table.workspaceId,
      table.agentName,
    ),
    check(
      'service_profile_not_bench_and_agent_check',
      sql`${table.benchId} is null or ${table.agentName} is null`,
    ),
    RowPolicies.workspaceRowPolicy('service_profile_workspace'),
  ],
).enableRLS();
