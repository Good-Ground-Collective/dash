import { sql } from 'drizzle-orm';
import {
  check,
  integer,
  pgTable,
  primaryKey,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { taskBenchLimitRanges } from '#src/tasks/contracts/task.ts';

/**
 * One row per bench whose owner chose its task limits, in minutes. A bench with no row keeps the defaults. Removing the bench or the person removes the row.
 */
export const taskBenchSettingsTable = pgTable(
  'task_bench_settings',
  {
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    benchId: uuid('bench_id')
      .notNull()
      .references(() => serviceProfileTable.principalId, {
        onDelete: 'cascade',
      }),
    taskTimeLimitMinutes: integer('task_time_limit_minutes').notNull(),
    chatSilenceLimitMinutes: integer('chat_silence_limit_minutes').notNull(),
    chatIdleTimeoutMinutes: integer('chat_idle_timeout_minutes').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.ownerUserId, table.benchId] }),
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
  ],
);
