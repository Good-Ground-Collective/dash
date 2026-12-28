import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import type { TaskChatMessageRepository } from '#src/tasks/repositories/task-chat-messages/task-chat-message-repository.ts';
import type { ChatTaskRepository } from '#src/tasks/repositories/tasks/chat-task-repository.ts';

const waitingResumableRequeuePropsSchema = z.object({
  messages: z.custom<Pick<TaskChatMessageRepository, 'pending'>>(),
  chatTasks: z.custom<Pick<ChatTaskRepository, 'resume'>>(),
});

export interface ResumableRequeue {
  /**
   * Queues a `resumable` chat again when something waits on it: an owner message its bench has not
   * acknowledged, or, for a mission, its own unfinished work, unless the owner paused or stopped
   * it. Answers the queued task, or `null` when the task stays as it is.
   */
  requeue(task: Task): Promise<Task | null>;
}

export class WaitingResumableRequeue implements ResumableRequeue {
  private readonly messages: Pick<TaskChatMessageRepository, 'pending'>;
  private readonly chatTasks: Pick<ChatTaskRepository, 'resume'>;

  constructor(props: z.input<typeof waitingResumableRequeuePropsSchema>) {
    const parsed = waitingResumableRequeuePropsSchema.parse(props);
    this.messages = parsed.messages;
    this.chatTasks = parsed.chatTasks;
  }

  async requeue(task: Task): Promise<Task | null> {
    if (task.state !== 'resumable') {
      return null;
    }
    const due =
      WaitingResumableRequeue.shouldRunAgain(task) ||
      (
        await this.messages.pending({
          workspaceId: task.workspaceId,
          taskId: task.id,
        })
      ).length > 0;
    return due
      ? this.chatTasks.resume({
          workspaceId: task.workspaceId,
          taskId: task.id,
        })
      : null;
  }

  /**
   * A mission runs again unless its owner asked it to stop, or paused it with no resume since. A
   * pause the bench had not heard counts, since releasing the mission records it as `pausedAt`.
   */
  private static shouldRunAgain(task: Task): boolean {
    const paused = task.pausedAt !== null && task.resumeRequestedAt === null;
    return task.mission !== null && task.stopRequestedAt === null && !paused;
  }
}
