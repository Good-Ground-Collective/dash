import { sql } from 'drizzle-orm';
import {
  bigint,
  doublePrecision,
  foreignKey,
  index,
  jsonb,
  pgTable,
  primaryKey,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { BenchMetricSample } from '#src/benches/contracts/bench-metrics.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * Each resource sample a bench reported, kept 48 hours. A bench has one sample per `sampled_at`, so
 * a daemon that resends after an outage stores each once. `rolled_up_at` is null until the sample's
 * 5-minute window has been rolled up; a sample that arrives late for a window already rolled up
 * starts out null again, and the next rollup run recomputes that window. It belongs to
 * `workspace_id`, its bench's workspace, which the row carries so that row-level security reads it
 * without looking up the bench.
 */
export const benchMetricSampleTable = pgTable(
  'bench_metric_sample',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    serviceProfileId: uuid('service_profile_id').notNull(),
    sampledAt: timestamp('sampled_at', { withTimezone: true }).notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    rolledUpAt: timestamp('rolled_up_at', { withTimezone: true }),
    cpuPercent: doublePrecision('cpu_percent').notNull(),
    memoryUsedBytes: bigint('memory_used_bytes', { mode: 'number' }).notNull(),
    memoryTotalBytes: bigint('memory_total_bytes', {
      mode: 'number',
    }).notNull(),
    disks: jsonb('disks').$type<BenchMetricSample['disks']>().notNull(),
    diskUsedBytes: bigint('disk_used_bytes', { mode: 'number' }).notNull(),
    networkBytesIn: bigint('network_bytes_in', { mode: 'number' }).notNull(),
    networkBytesOut: bigint('network_bytes_out', { mode: 'number' }).notNull(),
  },
  (table) => [
    foreignKey({
      name: 'bench_metric_sample_service_profile_workspace_fk',
      columns: [table.serviceProfileId, table.workspaceId],
      foreignColumns: [
        serviceProfileTable.principalId,
        serviceProfileTable.workspaceId,
      ],
    }).onDelete('cascade'),
    index('bench_metric_sample_workspace_bench_sampled_idx').on(
      table.workspaceId,
      table.serviceProfileId,
      table.sampledAt,
    ),
    primaryKey({
      name: 'bench_metric_sample_pk',
      columns: [table.serviceProfileId, table.sampledAt],
    }),
    index('bench_metric_sample_sampled_at_idx').on(table.sampledAt),
    index('bench_metric_sample_unrolled_idx')
      .on(table.sampledAt)
      .where(sql`${table.rolledUpAt} is null`),
    RowPolicies.workspaceRowPolicy('bench_metric_sample_workspace'),
  ],
).enableRLS();
