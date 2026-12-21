import { z } from 'zod';
import {
  taskStateSchema,
  threadStatusSchema,
} from '#lib/api/tasks/task-contracts.ts';
import type { LiveEventDefinition } from '#lib/live/live-event-stream.ts';

const taskUpdatedSchema = z.object({
  taskId: z.uuid(),
  threadId: z.uuid(),
  state: taskStateSchema,
});

const threadUpdatedSchema = z.object({
  threadId: z.uuid(),
  status: threadStatusSchema,
  objectiveId: z.string().nullable(),
});

/** The task events on Mission Control's `/events`, sent to the task's owner only. They carry ids and states, so a page that hears one reads again. */
export class TasksLiveEvents {
  static readonly UPDATED: LiveEventDefinition<
    z.infer<typeof taskUpdatedSchema>
  > = { name: 'task.updated', schema: taskUpdatedSchema };

  static readonly THREAD_UPDATED: LiveEventDefinition<
    z.infer<typeof threadUpdatedSchema>
  > = { name: 'task.thread-updated', schema: threadUpdatedSchema };
}
