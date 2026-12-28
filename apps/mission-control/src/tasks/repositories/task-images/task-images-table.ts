import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { taskImageMediaTypes } from '#src/tasks/images/definitions/task-image-limits/task-image-limits.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { TaskRowPolicies } from '#src/tasks/repositories/task-row-policies/task-row-policies.ts';

/**
 * An image sent for a task, stored under the task's starter in `owner_user_id` whoever uploaded it, named by the sha256 of its bytes. The bytes live in the object store under `object_key`, which that starter's tasks share, so the same image sent for two tasks is one object with a row for each. A row is deleted with its task, and its starter's account can't be deleted while it exists; the object is deleted by the service that removes a task's images, which leaves it when another row still names it.
 */
export const taskImageTable = pgTable(
  'task_image',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'restrict' }),
    taskId: uuid('task_id')
      .notNull()
      .references(() => taskTable.id, { onDelete: 'cascade' }),
    sha256: text('sha256').notNull(),
    mediaType: text('media_type', { enum: taskImageMediaTypes }).notNull(),
    bytes: integer('bytes').notNull(),
    objectKey: text('object_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique('task_image_task_sha256_unique').on(table.taskId, table.sha256),
    index('task_image_object_key_idx').on(table.objectKey),
    check(
      'task_image_media_type_check',
      sql`${table.mediaType} in ('image/png', 'image/jpeg', 'image/webp')`,
    ),
    TaskRowPolicies.taskRowPolicy('task_image_workspace', table.taskId),
  ],
).enableRLS();
