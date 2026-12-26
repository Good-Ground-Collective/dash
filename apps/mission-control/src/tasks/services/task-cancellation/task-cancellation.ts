import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import { unheldTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { TaskAlreadyEndedError, TaskNotFoundError } from '#src/tasks/errors.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import {
  RepositoryStoppableTaskLookup,
  type StoppableTaskLookup,
} from '#src/tasks/services/stoppable-task-lookup/stoppable-task-lookup.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import type { SignedInViewer } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const storedTaskCancellationPropsSchema = z.object({
  tasks: z.custom<TaskRepository>(),
  announcements: z.custom<TaskAnnouncements>(),
});

export interface TaskCancellation {
  /** Cancels a `queued` task or `resumable` chat at once, or asks a held task to stop. Rejects with `TaskNotFoundError` for a task `StoppableTaskLookup` doesn't give the person and with `TaskAlreadyEndedError` for one that ended. */
  cancel(props: SignedInViewer & { taskId: string }): Promise<Task>;
}

export class StoredTaskCancellation implements TaskCancellation {
  private readonly tasks: TaskRepository;
  private readonly announcements: TaskAnnouncements;
  private readonly stoppable: StoppableTaskLookup;

  constructor(props: z.input<typeof storedTaskCancellationPropsSchema>) {
    const parsed = storedTaskCancellationPropsSchema.parse(props);
    this.tasks = parsed.tasks;
    this.announcements = parsed.announcements;
    this.stoppable = new RepositoryStoppableTaskLookup(parsed);
  }

  async cancel(props: SignedInViewer & { taskId: string }): Promise<Task> {
    const task = await this.stoppable.find(props);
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
