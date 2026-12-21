import { z } from 'zod';

import {
  taskStateSchema,
  threadStatusSchema,
} from '#src/tasks/definitions/task-states/task-states.ts';

/** Sent to the task's owner when the task changes state, so an open page reads it again. It carries ids and the state only, never the question or the answer. */
export const taskUpdatedEventType = 'task.updated';

export const taskUpdatedEventSchema = z.object({
  taskId: z.uuid(),
  threadId: z.uuid(),
  state: taskStateSchema,
});

export type TaskUpdatedEvent = z.infer<typeof taskUpdatedEventSchema>;

/** Sent to the thread's owner when the thread changes, so an open page reads the list again. It carries ids and the status only. */
export const taskThreadUpdatedEventType = 'task.thread-updated';

export const taskThreadUpdatedEventSchema = z.object({
  threadId: z.uuid(),
  status: threadStatusSchema,
  objectiveId: z
    .string()
    .nullable()
    .describe('The objective the thread is linked to, or `null` when none.'),
});

export type TaskThreadUpdatedEvent = z.infer<
  typeof taskThreadUpdatedEventSchema
>;
