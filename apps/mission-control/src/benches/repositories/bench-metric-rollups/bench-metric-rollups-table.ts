import {
  doublePrecision,
  index,
  integer,
  pgTable,
  primaryKey,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { ServiceProfileRowPolicies } from '#src/auth/repositories/service-principals/service-profile-row-policies.ts';

/** The average and maximum of each metric over one finished 5-minute window of a bench's samples, kept 90 days. `disk_used` sums the volumes of each sample before it is averaged. A window is rewritten when a late sample lands in it. */
export const benchMetricRollupTable = pgTable(
  'bench_metric_rollup',
  {
    serviceProfileId: uuid('service_profile_id')
      .notNull()
      .references(() => serviceProfileTable.principalId, {
        onDelete: 'cascade',
      }),
    bucketStart: timestamp('bucket_start', { withTimezone: true }).notNull(),
    sampleCount: integer('sample_count').notNull(),
    cpuPercentAverage: doublePrecision('cpu_percent_average').notNull(),
    cpuPercentMaximum: doublePrecision('cpu_percent_maximum').notNull(),
    memoryUsedAverage: doublePrecision('memory_used_average').notNull(),
    memoryUsedMaximum: doublePrecision('memory_used_maximum').notNull(),
    diskUsedAverage: doublePrecision('disk_used_average').notNull(),
    diskUsedMaximum: doublePrecision('disk_used_maximum').notNull(),
    networkInAverage: doublePrecision('network_in_average').notNull(),
    networkInMaximum: doublePrecision('network_in_maximum').notNull(),
    networkOutAverage: doublePrecision('network_out_average').notNull(),
    networkOutMaximum: doublePrecision('network_out_maximum').notNull(),
  },
  (table) => [
    primaryKey({
      name: 'bench_metric_rollup_pk',
      columns: [table.serviceProfileId, table.bucketStart],
    }),
    index('bench_metric_rollup_bucket_start_idx').on(table.bucketStart),
    ServiceProfileRowPolicies.serviceProfileRowPolicy(
      'bench_metric_rollup_workspace',
      table.serviceProfileId,
    ),
  ],
).enableRLS();
