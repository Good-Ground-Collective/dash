import type { TaskChatState } from '#lib/server/tasks/task-chat-reader.ts';
import { TaskWording } from '#lib/tasks/task-wording.ts';

/** Why a failed mission failed, read from its chat's task. */
export class MissionChatFailure {
  /** The failed label with its reason, or `null` when the task isn't loaded, isn't the chat `taskId` names, or hasn't failed. */
  static of(props: {
    taskId: string | null;
    task: TaskChatState | null;
  }): string | null {
    if (props.task?.status !== 'loaded') return null;
    const { task } = props.task;
    if (task.id !== props.taskId || task.state !== 'failed') return null;

    return TaskWording.failedLabel(task.failureReason);
  }
}
