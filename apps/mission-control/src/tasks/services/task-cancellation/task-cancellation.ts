import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import { unheldTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { TaskAlreadyEndedError, TaskNotFoundError } from '#src/tasks/errors.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';

const storedTaskCancellationPropsSchema = z.object({
  tasks: z.custom<TaskRepository>(),
  announcements: z.custom<TaskAnnouncements>(),
});

export interface TaskCancellation {
  /** Cancels the person's `queued` task or `resumable` chat at once, or asks a held task to stop. It needs no workspace, so a person can always stop their own work. Rejects with `TaskNotFoundError` for a task that is not theirs and with `TaskAlreadyEndedError` for one that ended. */
  cancel(props: { ownerUserId: string; taskId: string }): Promise<Task>;
}

export class StoredTaskCancellation implements TaskCancellation {
  private readonly tasks: TaskRepository;
  private readonly announcements: TaskAnnouncements;

  constructor(props: z.input<typeof storedTaskCancellationPropsSchema>) {
    const parsed = storedTaskCancellationPropsSchema.parse(props);
    this.tasks = parsed.tasks;
    this.announcements = parsed.announcements;
  }

  async cancel(props: { ownerUserId: string; taskId: string }): Promise<Task> {
    const task = await this.tasks.findStartedBy(props);
    if (task === null) {
      throw new TaskNotFoundError({ taskId: props.taskId });
    }

    const now = new Date();
    const request = { workspaceId: task.workspaceId, taskId: task.id, now };
    const cancelled = unheldTaskStates.some((state) => state === task.state)
      ? await this.tasks.cancelQueued(request)
      : null;
    if (cancelled !== null) {
      await this.announcements.announce({ task: cancelled, now });
      return cancelled;
    }

    const requested = await this.tasks.requestCancel(request);
    if (requested === null) {
      throw new TaskAlreadyEndedError({ taskId: props.taskId });
    }
    return requested;
  }
}
