import { sql } from 'drizzle-orm';
import { check, integer, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { taskBenchLimitRanges } from '#src/tasks/contracts/task.ts';
import { ServiceProfileRowPolicies } from '#src/auth/repositories/service-principals/service-profile-row-policies.ts';

/**
 * One row per bench a member chose task limits, in minutes, and slots for. The bench is shared by
 * its workspace, so they bind every member's tasks on it. A bench with no row keeps the defaults,
 * and so do the slots while `max_slots` is null. `updated_by` is who saved them last, or null once
 * their account is deleted. Removing the bench removes the row.
 */
export const taskBenchSettingsTable = pgTable(
  'task_bench_settings',
  {
    benchId: uuid('bench_id')
      .primaryKey()
      .references(() => serviceProfileTable.principalId, {
        onDelete: 'cascade',
      }),
    taskTimeLimitMinutes: integer('task_time_limit_minutes').notNull(),
    chatSilenceLimitMinutes: integer('chat_silence_limit_minutes').notNull(),
    chatIdleTimeoutMinutes: integer('chat_idle_timeout_minutes').notNull(),
    maxSlots: integer('max_slots'),
    updatedBy: uuid('updated_by').references(() => userTable.id, {
      onDelete: 'set null',
    }),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'task_bench_settings_task_time_check',
      sql`${table.taskTimeLimitMinutes} between ${sql.raw(String(taskBenchLimitRanges.taskTimeLimitMinutes.min))} and ${sql.raw(String(taskBenchLimitRanges.taskTimeLimitMinutes.max))}`,
    ),
    check(
      'task_bench_settings_chat_silence_check',
      sql`${table.chatSilenceLimitMinutes} between ${sql.raw(String(taskBenchLimitRanges.chatSilenceLimitMinutes.min))} and ${sql.raw(String(taskBenchLimitRanges.chatSilenceLimitMinutes.max))}`,
    ),
    check(
      'task_bench_settings_chat_idle_check',
      sql`${table.chatIdleTimeoutMinutes} between ${sql.raw(String(taskBenchLimitRanges.chatIdleTimeoutMinutes.min))} and ${sql.raw(String(taskBenchLimitRanges.chatIdleTimeoutMinutes.max))}`,
    ),
    check(
      'task_bench_settings_max_slots_check',
      sql`${table.maxSlots} between ${sql.raw(String(taskBenchLimitRanges.maxSlots.min))} and ${sql.raw(String(taskBenchLimitRanges.maxSlots.max))}`,
    ),
    ServiceProfileRowPolicies.serviceProfileRowPolicy(
      'task_bench_settings_workspace',
      table.benchId,
    ),
  ],
).enableRLS();
