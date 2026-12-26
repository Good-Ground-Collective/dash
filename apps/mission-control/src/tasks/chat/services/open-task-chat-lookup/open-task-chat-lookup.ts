import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import type { TaskRequester } from '#src/tasks/contracts/task-requester.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import {
  TaskAlreadyEndedError,
  TaskNotChatError,
  TaskNotFoundError,
} from '#src/tasks/errors.ts';
import { StartedWork } from '#src/tasks/services/started-work/started-work.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';

const repositoryOpenTaskChatLookupPropsSchema = z.object({
  tasks: z.custom<Pick<TaskRepository, 'find' | 'findStartedBy'>>(),
});

export interface OpenTaskChatLookup {
  /** The person's chat in the workspace that can still be talked to. Rejects with `TaskNotFoundError` for a task that is not the person's there, with `TaskNotChatError` for one that is not a chat, and with `TaskAlreadyEndedError` for a chat that ended. */
  find(props: TaskRequester & { taskId: string }): Promise<Task>;
  /** As `find`, in whichever workspace the chat is. Only for a person stopping their own work. */
  findStartedBy(props: { ownerUserId: string; taskId: string }): Promise<Task>;
}

/** Finds the chats a person can still send to, so every way of sending to a chat refuses the same tasks for the same reasons. */
export class RepositoryOpenTaskChatLookup implements OpenTaskChatLookup {
  private readonly tasks: Pick<TaskRepository, 'find' | 'findStartedBy'>;

  constructor(props: z.input<typeof repositoryOpenTaskChatLookupPropsSchema>) {
    this.tasks = repositoryOpenTaskChatLookupPropsSchema.parse(props).tasks;
  }

  async find(props: TaskRequester & { taskId: string }): Promise<Task> {
    const task = StartedWork.by(
      props.ownerUserId,
      await this.tasks.find(props),
    );
    return RepositoryOpenTaskChatLookup.openChat(task, props.taskId);
  }

  async findStartedBy(props: {
    ownerUserId: string;
    taskId: string;
  }): Promise<Task> {
    const task = await this.tasks.findStartedBy(props);
    return RepositoryOpenTaskChatLookup.openChat(task, props.taskId);
  }

  private static openChat(task: Task | null, taskId: string): Task {
    if (task === null) {
      throw new TaskNotFoundError({ taskId });
    }
    if (task.kind !== 'chat') {
      throw new TaskNotChatError({ taskId: task.id });
    }
    if (!openTaskStates.some((state) => state === task.state)) {
      throw new TaskAlreadyEndedError({ taskId: task.id });
    }
    return task;
  }
}
