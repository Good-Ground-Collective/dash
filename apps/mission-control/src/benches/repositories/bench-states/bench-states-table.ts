import { jsonb, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type {
  BenchHarnessesPayload,
  BenchInfoPayload,
  BenchProcessesPayload,
} from '#src/benches/contracts/bench-state.ts';
import { ServiceProfileRowPolicies } from '#src/auth/repositories/service-principals/service-profile-row-policies.ts';

/** The latest of each report a bench sent: what it is, how its watched processes were doing and which harness versions it has, and when it last reported anything. One row per bench, created by its first report and deleted with its service account. */
export const benchStateTable = pgTable(
  'bench_state',
  {
    serviceProfileId: uuid('service_profile_id')
      .primaryKey()
      .references(() => serviceProfileTable.principalId, {
        onDelete: 'cascade',
      }),
    info: jsonb('info').$type<BenchInfoPayload>(),
    processes: jsonb('processes').$type<BenchProcessesPayload>(),
    harnesses: jsonb('harnesses').$type<BenchHarnessesPayload>(),
    lastReportedAt: timestamp('last_reported_at', {
      withTimezone: true,
    }).notNull(),
  },
  (table) => [
    ServiceProfileRowPolicies.serviceProfileRowPolicy(
      'bench_state_workspace',
      table.serviceProfileId,
    ),
  ],
).enableRLS();
