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

/** The task events on Mission Control's `/events`, sent to every member of the task's workspace. They carry ids and states, so a page that hears one reads again. */
export class TasksLiveEvents {
  static readonly UPDATED: LiveEventDefinition<
    z.infer<typeof taskUpdatedSchema>
  > = { name: 'task.updated', schema: taskUpdatedSchema };

  static readonly THREAD_UPDATED: LiveEventDefinition<
    z.infer<typeof threadUpdatedSchema>
  > = { name: 'task.thread-updated', schema: threadUpdatedSchema };

  /** The task event for one task. `taskId` is asked when an event arrives. */
  static updatedFor(
    taskId: () => string | null,
  ): LiveEventDefinition<z.infer<typeof taskUpdatedSchema>> {
    return {
      name: TasksLiveEvents.UPDATED.name,
      schema: taskUpdatedSchema.refine(
        (updated) => updated.taskId === taskId(),
      ),
    };
  }

  /**
   * The task event for tasks of one thread. `threadId` is asked when an event arrives, so it
   * follows the thread the page shows now. While it answers `null`, any task's change counts,
   * so a failed read gets another try.
   */
  static updatedIn(
    threadId: () => string | null,
  ): LiveEventDefinition<z.infer<typeof taskUpdatedSchema>> {
    return {
      name: TasksLiveEvents.UPDATED.name,
      schema: taskUpdatedSchema.refine((updated) =>
        TasksLiveEvents.isOf(updated, threadId()),
      ),
    };
  }

  /** The thread event for one thread, with `threadId` asked as `updatedIn` asks it. */
  static threadChangedIn(
    threadId: () => string | null,
  ): LiveEventDefinition<z.infer<typeof threadUpdatedSchema>> {
    return {
      name: TasksLiveEvents.THREAD_UPDATED.name,
      schema: threadUpdatedSchema.refine((updated) =>
        TasksLiveEvents.isOf(updated, threadId()),
      ),
    };
  }

  /**
   * The thread event for threads linked to one objective. `objectiveId` is asked when an event
   * arrives, so it follows the objective the page shows now. While it answers `null`, any
   * linked thread's change counts, so a failed read gets another try.
   */
  static threadUpdatedFor(
    objectiveId: () => string | null,
  ): LiveEventDefinition<z.infer<typeof threadUpdatedSchema>> {
    return {
      name: TasksLiveEvents.THREAD_UPDATED.name,
      schema: threadUpdatedSchema.refine((updated) => {
        const own = objectiveId();
        return (
          updated.objectiveId !== null &&
          (own === null || updated.objectiveId === own)
        );
      }),
    };
  }

  private static isOf(
    updated: { threadId: string },
    threadId: string | null,
  ): boolean {
    return threadId === null || updated.threadId === threadId;
  }
}
