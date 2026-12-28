import { sql } from 'drizzle-orm';
import {
  check,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { samplingIntervalLimits } from '#src/benches/definitions/bench-config-defaults/bench-config-defaults.ts';
import { benchOperatingSystems } from '#src/benches/definitions/bench-operating-system/bench-operating-system.ts';
import { ServiceProfileRowPolicies } from '#src/auth/repositories/service-principals/service-profile-row-policies.ts';

/**
 * What one bench changes from Dash's defaults, so a change to the defaults reaches every bench that hasn't overridden them. One row per bench account, made the first time its daemon asks for its config or a person edits it, and deleted with the account.
 *
 * `os` is the operating system the bench last reported. `watch_added` and `watch_removed` are process names added to and removed from that system's default watch list, and a null `sampling_interval_seconds` means the default interval.
 */
export const benchConfigTable = pgTable(
  'bench_config',
  {
    principalId: uuid('principal_id')
      .primaryKey()
      .references(() => serviceProfileTable.principalId, {
        onDelete: 'cascade',
      }),
    os: text('os', { enum: benchOperatingSystems }),
    watchAdded: text('watch_added')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    watchRemoved: text('watch_removed')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    samplingIntervalSeconds: integer('sampling_interval_seconds'),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'bench_config_sampling_interval_check',
      sql`${table.samplingIntervalSeconds} is null or ${table.samplingIntervalSeconds} between ${sql.raw(String(samplingIntervalLimits.min))} and ${sql.raw(String(samplingIntervalLimits.max))}`,
    ),
    ServiceProfileRowPolicies.serviceProfileRowPolicy(
      'bench_config_workspace',
      table.principalId,
    ),
  ],
).enableRLS();
