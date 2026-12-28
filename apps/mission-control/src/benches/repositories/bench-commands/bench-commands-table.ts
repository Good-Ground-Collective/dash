import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { benchCommandStatuses } from '#src/benches/definitions/bench-command-statuses/bench-command-statuses.ts';
import { ServiceProfileRowPolicies } from '#src/auth/repositories/service-principals/service-profile-row-policies.ts';

/**
 * Each harness update a person asked a bench for, kept after it ends so the bench's page shows how the last one went. It is deleted with the bench's account, and the account of the person who asked can't be deleted while it exists.
 *
 * A command is `pending` until the bench's daemon fetches it, `running` from then until the daemon reports a result, and then `succeeded`, `failed` or `deferred`. A bench has at most one unfinished command per harness. `exit_status` is null when no command ran, and `output_tail` is untrusted text from the bench.
 */
export const benchCommandTable = pgTable(
  'bench_command',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    serviceProfileId: uuid('service_profile_id')
      .notNull()
      .references(() => serviceProfileTable.principalId, {
        onDelete: 'cascade',
      }),
    harnessId: text('harness_id').notNull(),
    requestedByUserId: uuid('requested_by_user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'restrict' }),
    status: text('status', { enum: benchCommandStatuses })
      .notNull()
      .default('pending'),
    requestedAt: timestamp('requested_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    exitStatus: integer('exit_status'),
    outputTail: text('output_tail'),
    versionAfter: text('version_after'),
  },
  (table) => [
    uniqueIndex('bench_command_unfinished_idx')
      .on(table.serviceProfileId, table.harnessId)
      .where(sql`${table.status} in ('pending', 'running')`),
    index('bench_command_requested_idx').on(
      table.serviceProfileId,
      table.requestedAt,
    ),
    check(
      'bench_command_status_check',
      sql`${table.status} in ('pending', 'running', 'succeeded', 'failed', 'deferred')`,
    ),
    ServiceProfileRowPolicies.serviceProfileRowPolicy(
      'bench_command_workspace',
      table.serviceProfileId,
    ),
  ],
).enableRLS();
