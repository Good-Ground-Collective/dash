import {
  type AgentStop,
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
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { ServiceProfileRowPolicies } from '#src/auth/repositories/service-principals/service-profile-row-policies.ts';

/**
 * The `agent.stop` requests people made from a mission, waiting for the forwarder of the key that
 * reported the mission to collect them. `id` is the envelope id. A request is pending until
 * `delivered_at` or `expired_at` is set, and only one is pending per key and session at a time.
 * `expired_at` is set when a later request finds the pending one past the expiry bound; reads
 * treat an undelivered stop past the bound as expired whether or not that has happened yet. It is deleted
 * with the service account it is addressed to, and the account of the person who asked can't be
 * deleted while it exists.
 *
 * `repository`, `scope_kind` and `scope_id` name the mission the request was made from, so its
 * delivery can tell an open Objective page to read the mission again.
 */
export const missionStopTable = pgTable(
  'mission_stop',
  {
    id: uuid('id').primaryKey(),
    sessionId: text('session_id').notNull(),
    reportedBy: uuid('reported_by')
      .notNull()
      .references(() => serviceProfileTable.principalId, {
        onDelete: 'cascade',
      }),
    requestedByUserId: uuid('requested_by_user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'restrict' }),
    repository: text('repository').notNull().default(''),
    scopeKind: text('scope_kind', { enum: missionScopeKinds }).notNull(),
    scopeId: text('scope_id').notNull(),
    message: jsonb('message').$type<AgentStop>().notNull(),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull(),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    expiredAt: timestamp('expired_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('mission_stop_pending_idx')
      .on(table.reportedBy, table.sessionId)
      .where(sql`${table.deliveredAt} is null and ${table.expiredAt} is null`),
    index('mission_stop_session_idx').on(
      table.reportedBy,
      table.sessionId,
      table.requestedAt,
    ),
    index('mission_stop_requested_by_idx').on(table.requestedByUserId),
    check(
      'mission_stop_scope_kind_check',
      sql`${table.scopeKind} in (${sql.join(
        missionScopeKinds.map((kind) => sql.raw(`'${kind}'`)),
        sql`, `,
      )})`,
    ),
    ServiceProfileRowPolicies.serviceProfileRowPolicy(
      'mission_stop_workspace',
      table.reportedBy,
    ),
  ],
).enableRLS();
