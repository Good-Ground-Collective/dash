import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import type { TaskRequester } from '#src/tasks/contracts/task-requester.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import {
  TaskAlreadyEndedError,
  TaskNotChatError,
  TaskNotFoundError,
} from '#src/tasks/errors.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import {
  RepositoryStoppableTaskLookup,
  type StoppableTaskLookup,
} from '#src/tasks/services/stoppable-task-lookup/stoppable-task-lookup.ts';
import type { SignedInViewer } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const repositoryOpenTaskChatLookupPropsSchema = z.object({
  tasks: z.custom<Pick<TaskRepository, 'find' | 'findStartedBy'>>(),
});

export interface OpenTaskChatLookup {
  /** The workspace's chat that can still be talked to, whoever started it. Rejects with `TaskNotFoundError` for a task that is not of the workspace, with `TaskNotChatError` for one that is not a chat, and with `TaskAlreadyEndedError` for a chat that ended. */
  find(props: TaskRequester & { taskId: string }): Promise<Task>;
  /** As `find`, over the tasks `StoppableTaskLookup` gives the person. Only for stopping work. */
  findStoppable(props: SignedInViewer & { taskId: string }): Promise<Task>;
}

/** Finds the chats a person can still send to, so every way of sending to a chat refuses the same tasks for the same reasons. */
export class RepositoryOpenTaskChatLookup implements OpenTaskChatLookup {
  private readonly tasks: Pick<TaskRepository, 'find'>;
  private readonly stoppable: StoppableTaskLookup;

  constructor(props: z.input<typeof repositoryOpenTaskChatLookupPropsSchema>) {
    const parsed = repositoryOpenTaskChatLookupPropsSchema.parse(props);
    this.tasks = parsed.tasks;
    this.stoppable = new RepositoryStoppableTaskLookup(parsed);
  }

  async find(props: TaskRequester & { taskId: string }): Promise<Task> {
    const task = await this.tasks.find(props);
    return RepositoryOpenTaskChatLookup.openChat(task, props.taskId);
  }

  async findStoppable(
    props: SignedInViewer & { taskId: string },
  ): Promise<Task> {
    const task = await this.stoppable.find(props);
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
