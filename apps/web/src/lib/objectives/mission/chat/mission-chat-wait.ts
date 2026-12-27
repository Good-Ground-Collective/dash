import type { TaskChatState } from '#lib/server/tasks/task-chat-reader.ts';
import { TaskBenchPresence } from '#lib/tasks/task-bench-presence.ts';
import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';
import { TaskStateView } from '#lib/tasks/task-state-view.ts';

/** What a queued mission waits for, its bench or a Claude token, read from its chat's task. */
export class MissionChatWait {
  /** The task state's own label, or `null` when the task isn't loaded, isn't the chat `taskId` names, or waits for neither. */
  static of(props: {
    taskId: string | null;
    task: TaskChatState | null;
    benches: TaskBenchChoices | null;
  }): string | null {
    if (props.task?.status !== 'loaded') return null;
    if (props.task.task.id !== props.taskId) return null;

    const view = TaskStateView.of({
      task: props.task.task,
      benchOnline: TaskBenchPresence.isOnline({
        choices: props.benches,
        benchId: props.task.task.benchId,
      }),
    });
    return view.kind === 'waiting-for-bench' ||
      view.kind === 'waiting-for-token'
      ? view.label
      : null;
  }
}
