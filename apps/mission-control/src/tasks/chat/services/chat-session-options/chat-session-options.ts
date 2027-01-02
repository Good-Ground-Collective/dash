import { z } from 'zod';

import type {
  ChatModels,
  SessionOptions,
} from '#src/tasks/contracts/session-options/session-options.ts';
import type { TaskRequester } from '#src/tasks/contracts/task-requester.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { TaskNotFoundError } from '#src/tasks/errors.ts';
import type { TaskSessionOptionsRepository } from '#src/tasks/repositories/task-session-options/task-session-options-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';

const reportedChatSessionOptionsPropsSchema = z.object({
  tasks: z.custom<Pick<TaskRepository, 'find'>>(),
  sessionOptions:
    z.custom<Pick<TaskSessionOptionsRepository, 'models' | 'commands'>>(),
});

/** The models and commands a chat offers. A task that is not a chat offers none. */
export interface ChatSessionOptions {
  /** The models of a task the caller has read, as `TaskSessionOptionsRepository.models` answers them. */
  models(props: { task: Task }): Promise<ChatModels>;
  /**
   * The commands of the workspace's task, as `TaskSessionOptionsRepository.commands` answers them.
   * Rejects with `TaskNotFoundError` for a task that is not of the workspace.
   */
  commands(
    props: TaskRequester & { taskId: string },
  ): Promise<SessionOptions['commands']>;
}

/** What chats' sessions reported, read from where the reports are stored. */
export class ReportedChatSessionOptions implements ChatSessionOptions {
  private readonly tasks: Pick<TaskRepository, 'find'>;
  private readonly sessionOptions: Pick<
    TaskSessionOptionsRepository,
    'models' | 'commands'
  >;

  constructor(props: z.input<typeof reportedChatSessionOptionsPropsSchema>) {
    const parsed = reportedChatSessionOptionsPropsSchema.parse(props);
    this.tasks = parsed.tasks;
    this.sessionOptions = parsed.sessionOptions;
  }

  async models(props: { task: Task }): Promise<ChatModels> {
    const chat = this.chatOf(props.task);
    return chat === null
      ? { models: [], currentModel: null }
      : this.sessionOptions.models(chat);
  }

  async commands(
    props: TaskRequester & { taskId: string },
  ): Promise<SessionOptions['commands']> {
    const task = await this.tasks.find(props);
    if (task === null) {
      throw new TaskNotFoundError({ taskId: props.taskId });
    }

    const chat = this.chatOf(task);
    return chat === null ? [] : this.sessionOptions.commands(chat);
  }

  /** Where the task's reports are read from, or `null` for a task that is not a chat. */
  private chatOf(task: Task): { workspaceId: string; taskId: string } | null {
    return task.kind === 'chat'
      ? { workspaceId: task.workspaceId, taskId: task.id }
      : null;
  }
}
